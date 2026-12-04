"""Telegram only: part-time, entry-level remote jobs the owner can apply to.

Source: Himalayas' free API (remote-only job board), filtered server-side by
employment type, seniority and country (worldwide listings + ones naming it).
No LLM: every field comes straight from the listing.

Ranking: data / ML roles, then roles that mention AI, then other real roles, then AI-training gigs
(rating, labelling, recording data for AI). One listing per company, gigs for
languages the owner doesn't speak are dropped, and a listing shown on an earlier
day never comes back (db.part_time_shown).

Manual test:
    python -m pipeline.part_time        # print today's picks, record nothing
"""
from __future__ import annotations

import logging
import re
import sys
from dataclasses import dataclass
from datetime import datetime, timezone

import httpx

from .config import SOURCES, settings

log = logging.getLogger("part_time")

API = "https://himalayas.app/jobs/api/search"
MAX_PAGES = 3  # 20 listings a page, newest first

# Actual data / ML work in the title …
DATA_ROLE = re.compile(
    r"\b(data|analyst|analytics|machine learning|ML|python|SQL|BI|power ?bi|tableau|scientist|statistic\w*|"
    r"research assistant|NLP|LLM|deep learning|computer vision|excel|dashboard\w*)\b",
    re.IGNORECASE,
)
# … ranks above a role that only mentions AI (e.g. "Sales Representative - Enterprise AI").
AI_MENTION = re.compile(r"\b(AI|artificial intelligence|generative|GenAI)\b", re.IGNORECASE)
GIG = re.compile(
    r"\b(evaluat\w*|rater|rating|annotat\w*|label+\w*|AI trainer|trainer specialist|transcri\w*|recording|"
    r"selfies?|video data|data collection|paid task|assessor|AI tutor|prompt writer|voice)\b",
    re.IGNORECASE,
)
GIG_COMPANIES = re.compile(
    r"\b(telus|mindrift|welocalize|micro1|alignerr|outlier|dataannotation|appen|summa linguae|innodata|"
    r"toloka|remotasks|scale ai|lxt|oneforma|handshake)\b",
    re.IGNORECASE,
)
FLEXIBLE = re.compile(r"\b(part[- ]?time|flexible (hours|schedule)|hours (a|per) week|hrs/week|set your own hours)\b", re.IGNORECASE)
LANGUAGES = (
    "Arabic Bangla Bengali Bulgarian Cantonese Chinese Croatian Czech Danish Dutch English Estonian Filipino Finnish "
    "French German Greek Hebrew Hindi Hungarian Indonesian Italian Japanese Kannada Korean Latvian Lithuanian Malay "
    "Malayalam Mandarin Marathi Norwegian Persian Farsi Polish Portuguese Punjabi Romanian Russian Serbian Slovak "
    "Slovenian Spanish Swahili Swedish Tagalog Tamil Telugu Thai Turkish Ukrainian Urdu Vietnamese"
).split()
LANGUAGE_RE = re.compile(r"\b(" + "|".join(LANGUAGES) + r")\b", re.IGNORECASE)


@dataclass
class PartTimeJob:
    title: str
    company: str
    url: str
    where: str          # "Worldwide" or the countries named
    pay: str | None     # "$15–25/hour" when the listing states it
    kind: str           # "data" | "ai" | "role" | "gig"
    published: datetime


def _cfg() -> dict:
    return SOURCES.get("part_time_jobs") or {}


def classify(title: str, company: str) -> str:
    if GIG.search(title) or GIG_COMPANIES.search(company):
        return "gig"
    if DATA_ROLE.search(title):
        return "data"
    return "ai" if AI_MENTION.search(title) else "role"


def wrong_language(title: str, allowed: list[str]) -> bool:
    ok = {a.lower() for a in allowed}
    return any(m.lower() not in ok for m in LANGUAGE_RE.findall(title))


def where_label(countries: list[str], home: str) -> str:
    """'Worldwide', a short list, or 'Algeria + 147 more countries' for long ones."""
    if not countries:
        return "Worldwide"
    if len(countries) <= 3:
        return ", ".join(countries)
    if home and home in countries:
        return f"{home} + {len(countries) - 1} more countries"
    return f"{len(countries)} countries"


def _pay(j: dict) -> str | None:
    lo, hi = j.get("minSalary"), j.get("maxSalary")
    period = (j.get("salaryPeriod") or "").lower()
    period = {"hourly": "hour", "daily": "day", "weekly": "week", "monthly": "month", "yearly": "year",
              "annual": "year", "annually": "year"}.get(period, period)
    if not lo and not hi:
        return None
    cur = {"USD": "$", "EUR": "€", "GBP": "£"}.get(j.get("currency") or "", (j.get("currency") or "") + " ")
    fmt = lambda v: f"{v:,.0f}" if v >= 100 else f"{v:g}"
    amount = f"{cur}{fmt(lo)}–{fmt(hi)}" if lo and hi and lo != hi else f"{cur}{fmt(lo or hi)}"
    return amount + (f"/{period}" if period else "")


def to_job(j: dict) -> PartTimeJob | None:
    title, company = (j.get("title") or "").strip(), (j.get("companyName") or "").strip()
    url = j.get("applicationLink") or ""
    if not title or not url.startswith("https://"):
        return None
    where = where_label(j.get("locationRestrictions") or [], _cfg().get("country_name", ""))
    return PartTimeJob(
        title=title, company=company, url=url, where=where, pay=_pay(j), kind=classify(title, company),
        published=datetime.fromtimestamp(j.get("pubDate") or 0, tz=timezone.utc),
    )


def fetch_listings(client: httpx.Client) -> list[dict]:
    """Part-time entry-level listings (+ flexible-hours contracts) open to the configured country."""
    cfg = _cfg()
    base = {"seniority": "Entry-level", "country": cfg.get("country", ""), "sort": "recent"}
    kinds = ["Part Time"] + (["Contractor"] if cfg.get("include_flexible_contracts", True) else [])
    out: list[dict] = []
    for kind in kinds:
        for page in range(1, MAX_PAGES + 1):
            resp = client.get(API, params={**base, "employment_type": kind, "page": page})
            resp.raise_for_status()
            jobs = resp.json().get("jobs") or []
            if kind == "Contractor":  # only contracts that are actually part-time / flexible
                jobs = [j for j in jobs if FLEXIBLE.search(f"{j.get('title', '')} {j.get('excerpt', '')} {j.get('description', '')[:1500]}")]
            out += jobs
            if len(resp.json().get("jobs") or []) < 20:
                break
    return out


def pick(listings: list[dict], shown_before: set[str], now: datetime | None = None) -> list[PartTimeJob]:
    """Fresh, unseen, one per company, in the languages allowed; data/AI roles → other roles → gigs."""
    cfg = _cfg()
    now = now or datetime.now(timezone.utc)
    max_age = cfg.get("max_age_days", 7) * 86400
    langs = cfg.get("languages", ["English"])
    seen_urls: set[str] = set()
    jobs: list[PartTimeJob] = []
    for raw in listings:
        job = to_job(raw)
        if (job is None or job.url in shown_before or job.url in seen_urls
                or (now - job.published).total_seconds() > max_age or wrong_language(job.title, langs)):
            continue
        seen_urls.add(job.url)
        jobs.append(job)
    order = {"data": 0, "ai": 1, "role": 2, "gig": 3}
    jobs.sort(key=lambda j: (order[j.kind], -j.published.timestamp()))
    picked: list[PartTimeJob] = []
    companies: set[str] = set()
    for job in jobs:
        if job.company.lower() in companies:
            continue
        companies.add(job.company.lower())
        picked.append(job)
        if len(picked) >= cfg.get("max_items", 5):
            break
    return picked


def todays_picks(day: str, conn=None) -> list[PartTimeJob]:
    """Best-effort: [] on any failure (the digest goes out without the block)."""
    if not _cfg().get("enabled"):
        return []
    try:
        shown = set()
        if conn is not None:
            from . import db
            shown = db.part_time_shown_before(conn, day)
        with httpx.Client(timeout=settings.http_timeout, headers={"User-Agent": settings.user_agent}) as client:
            listings = fetch_listings(client)
        picks = pick(listings, shown)
        log.info("part-time jobs: %d listings -> %d picks", len(listings), len(picks))
        return picks
    except Exception as exc:  # noqa: BLE001
        log.warning("part-time jobs FAILED: %s", exc)
        return []


def main() -> int:
    from . import config  # noqa: F401  (loads .env + logging)
    from . import db
    from .notify import build_part_time_block

    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    day = datetime.now(timezone.utc).date().isoformat()
    conn = db.connect() if db.database_url() else None
    try:
        picks = todays_picks(day, conn)
    finally:
        if conn is not None:
            conn.close()
    print("\n".join(build_part_time_block(picks)) or "(no picks)")
    return 0


if __name__ == "__main__":
    sys.exit(main())

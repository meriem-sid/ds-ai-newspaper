"""Stage 1 — Multi-source ingestion.

Every fetcher returns list[RawItem] and never raises: a broken source is logged
and skipped so one dead feed can't kill the daily edition.

Phase 1: Bucket A (RSS, arXiv, Hugging Face Daily Papers, Hacker News).
Phase 2 adds Bucket B (Kaggle, Tavily hackathons) and Bucket C (jobs, webinars).
"""
from __future__ import annotations

import calendar
import html
import json
import logging
import os
import re
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import feedparser
import httpx
from pydantic import ValidationError

from .config import SOURCES, settings
from .models import RawItem

log = logging.getLogger("ingest")

_TAG_RE = re.compile(r"<[^>]+>")
_WS_RE = re.compile(r"\s+")


def clean_text(text: str | None, limit: int = 700) -> str:
    """Strip HTML tags/entities and collapse whitespace."""
    if not text:
        return ""
    text = html.unescape(_TAG_RE.sub(" ", text))
    text = _WS_RE.sub(" ", text).strip()
    return text[:limit].rsplit(" ", 1)[0] + "…" if len(text) > limit else text


def _client() -> httpx.Client:
    return httpx.Client(
        timeout=settings.http_timeout,
        follow_redirects=True,
        headers={"User-Agent": settings.user_agent},
    )


# Strict "this story is about Algeria" test for items from general sources: the country or
# capital named outright, or an Algerian (.dz) website. City names alone are too ambiguous
# outside Algeria-specific searches ("Constantine", "Oran"), so they aren't used here.
ALGERIA_STRICT_RE = re.compile(r"\b(alg[eé]ri[ea]n?s?|alg[eé]rienn?e?s?|algiers|alger)\b|الجزائر", re.IGNORECASE)


def mentions_algeria(url: str, *texts: str | None) -> bool:
    host = re.sub(r"^https?://", "", url or "").split("/")[0].lower()
    return host.endswith(".dz") or any(ALGERIA_STRICT_RE.search(t or "") for t in texts)


def _make(items: list[RawItem], **kwargs) -> None:
    """Build a RawItem, silently dropping anything with an invalid URL/title.
    Any item that is about Algeria is tagged region "DZ" (for the site's Algeria filter)."""
    try:
        if not kwargs.get("title"):
            return
        if not kwargs.get("region") and mentions_algeria(kwargs.get("url", ""), kwargs.get("title"), kwargs.get("raw_snippet")):
            kwargs["region"] = "DZ"
        items.append(RawItem(**kwargs))
    except ValidationError:
        log.debug("dropped invalid item: %s", kwargs.get("url"))


def _entry_date(entry) -> datetime | None:
    """feedparser gives UTC struct_time; calendar.timegm is the correct inverse."""
    for key in ("published_parsed", "updated_parsed", "created_parsed"):
        st = entry.get(key)
        if st:
            return datetime.fromtimestamp(calendar.timegm(st), tz=timezone.utc)
    return None


# ── RSS / Atom ──────────────────────────────────────────────────────────────


def _fetch_feed(client: httpx.Client, name: str, url: str) -> list[RawItem]:
    items: list[RawItem] = []
    try:
        try:
            resp = client.get(url)
        except (httpx.TimeoutException, httpx.ConnectError):
            log.info("rss  %-20s connect/timeout error; retrying once with a longer timeout", name)
            resp = client.get(url, timeout=settings.http_timeout * 3)
        resp.raise_for_status()
        parsed = feedparser.parse(resp.content)
        if parsed.bozo and not parsed.entries:
            raise ValueError(f"unparseable feed: {parsed.bozo_exception}")
        for e in parsed.entries[:50]:
            _make(
                items,
                title=clean_text(e.get("title"), 300),
                url=e.get("link", ""),
                source=name,
                published_at=_entry_date(e),
                raw_snippet=clean_text(e.get("summary") or e.get("description")),
                bucket="A",
            )
        log.info("rss  %-20s %3d items", name, len(items))
    except Exception as exc:  # noqa: BLE001 — never let one feed kill the run
        log.warning("rss  %-20s FAILED: %s", name, exc)
    return items


def fetch_rss(client: httpx.Client) -> list[RawItem]:
    feeds = SOURCES.get("rss") or []
    with ThreadPoolExecutor(max_workers=8) as pool:
        results = pool.map(lambda f: _fetch_feed(client, f["name"], f["url"]), feeds)
    return [item for batch in results for item in batch]


# ── arXiv ───────────────────────────────────────────────────────────────────


def fetch_arxiv(client: httpx.Client) -> list[RawItem]:
    cfg = SOURCES.get("arxiv") or {}
    if not cfg.get("enabled"):
        return []
    items: list[RawItem] = []
    query = " OR ".join(f"cat:{c}" for c in cfg.get("categories", ["cs.AI"]))
    try:
        resp = client.get(
            "https://export.arxiv.org/api/query",
            params={
                "search_query": query,
                "sortBy": "submittedDate",
                "sortOrder": "descending",
                "max_results": cfg.get("max_results", 60),
            },
        )
        resp.raise_for_status()
        for e in feedparser.parse(resp.content).entries:
            # Canonical abstract URL without version suffix, so v1/v2 dedupe.
            url = re.sub(r"v\d+$", "", e.get("id", "")).replace("http://", "https://")
            _make(
                items,
                title=clean_text(e.get("title"), 300),
                url=url,
                source="arXiv",
                published_at=_entry_date(e),
                raw_snippet=clean_text(e.get("summary")),
                bucket="A",
                max_age_hours=cfg.get("window_hours"),
            )
        log.info("arxiv                     %3d items", len(items))
    except Exception as exc:  # noqa: BLE001
        log.warning("arxiv FAILED: %s", exc)
    return items


# ── Hugging Face Daily Papers ───────────────────────────────────────────────


def _parse_iso(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def fetch_hf_daily_papers(client: httpx.Client) -> list[RawItem]:
    cfg = SOURCES.get("hf_daily_papers") or {}
    if not cfg.get("enabled"):
        return []
    items: list[RawItem] = []
    try:
        resp = client.get("https://huggingface.co/api/daily_papers", params={"limit": 100})
        resp.raise_for_status()
        for entry in resp.json():
            paper = entry.get("paper") or {}
            upvotes = int(paper.get("upvotes") or 0)
            if upvotes < cfg.get("min_upvotes", 0) or not paper.get("id"):
                continue
            _make(
                items,
                title=clean_text(paper.get("title") or entry.get("title"), 300),
                url=f"https://huggingface.co/papers/{paper['id']}",
                source="HF Daily Papers",
                # The day HF featured it — not the (older) arXiv publication date.
                published_at=_parse_iso(paper.get("submittedOnDailyAt") or entry.get("publishedAt")),
                raw_snippet=clean_text(paper.get("summary") or entry.get("summary")),
                bucket="A",
                signal=upvotes,
                max_age_hours=cfg.get("window_hours"),
            )
        log.info("hf daily papers           %3d items", len(items))
    except Exception as exc:  # noqa: BLE001
        log.warning("hf daily papers FAILED: %s", exc)
    return items


# ── Hacker News (Algolia) ───────────────────────────────────────────────────


def fetch_hackernews(client: httpx.Client) -> list[RawItem]:
    cfg = SOURCES.get("hackernews") or {}
    if not cfg.get("enabled"):
        return []
    items: list[RawItem] = []
    since = int((datetime.now(timezone.utc) - timedelta(hours=24)).timestamp())
    pattern = re.compile(r"\b(" + "|".join(cfg.get("keywords", [])) + r")\b", re.IGNORECASE)
    try:
        resp = client.get(
            "https://hn.algolia.com/api/v1/search_by_date",
            params={
                "tags": "story",
                "numericFilters": f"created_at_i>{since},points>{cfg.get('min_points', 50)}",
                "hitsPerPage": 300,
            },
        )
        resp.raise_for_status()
        hits = resp.json().get("hits", [])
        for h in hits:
            title = h.get("title") or ""
            if not pattern.search(title):
                continue
            hn_link = f"https://news.ycombinator.com/item?id={h['objectID']}"
            snippet = clean_text(h.get("story_text")) or f"{h.get('points', 0)} points, {h.get('num_comments', 0)} comments on Hacker News."
            _make(
                items,
                title=clean_text(title, 300),
                url=h.get("url") or hn_link,  # Ask HN / Show HN text posts have no external URL
                source="Hacker News",
                published_at=_parse_iso(h.get("created_at")),
                raw_snippet=snippet,
                bucket="A",
                signal=int(h.get("points") or 0),
            )
        log.info("hacker news               %3d items (of %d >%d pts)", len(items), len(hits), cfg.get("min_points", 50))
    except Exception as exc:  # noqa: BLE001
        log.warning("hacker news FAILED: %s", exc)
    return items


# ── Kaggle (Bucket B) ───────────────────────────────────────────────────────


def _kaggle_auth() -> dict:
    key = (os.getenv("KAGGLE_KEY") or os.getenv("KAGGLE_API_TOKEN") or "").strip()
    user = (os.getenv("KAGGLE_USERNAME") or "").strip()
    if key.startswith("KGAT_"):  # new-style API token → Bearer auth
        return {"headers": {"Authorization": f"Bearer {key}"}}
    if key and user:             # legacy kaggle.json key → HTTP basic auth
        return {"auth": (user, key)}
    return {}


def fetch_kaggle(client: httpx.Client) -> list[RawItem]:
    cfg = SOURCES.get("kaggle") or {}
    auth = _kaggle_auth()
    if not cfg.get("enabled") or not auth:
        return []
    items: list[RawItem] = []
    try:
        for page in range(1, cfg.get("pages", 1) + 1):
            resp = client.get(
                "https://www.kaggle.com/api/v1/competitions/list",
                params={"sortBy": "recentlyCreated", "page": page},
                **auth,
            )
            resp.raise_for_status()
            for c in resp.json():
                deadline = (c.get("deadline") or "")[:10] or None
                facts = [
                    f"Kaggle {c.get('category') or ''} competition hosted by {c.get('hostName') or c.get('organizationName') or 'Kaggle'}.",
                    f"Reward: {c['reward']}." if c.get("reward") else "",
                    f"Final submission deadline: {deadline}." if deadline else "",
                    f"Teams so far: {c['teamCount']}." if c.get("teamCount") is not None else "",
                    clean_text(c.get("description"), 400),
                ]
                _make(
                    items,
                    title=clean_text(c.get("title"), 300),
                    url=c.get("url") or c.get("ref") or "",
                    source="Kaggle",
                    # "recently created" ≈ recently opened to entrants
                    published_at=_parse_iso(c.get("enabledDate") or c.get("dateCreated")),
                    raw_snippet=" ".join(f for f in facts if f),
                    bucket="B",
                    known_deadline=deadline,  # structured API value: trusted over the LLM
                    category_hint="hackathon",
                    max_age_hours=cfg.get("window_hours"),
                    signal=int(c.get("teamCount") or 0),
                )
        log.info("kaggle                    %3d items", len(items))
    except Exception as exc:  # noqa: BLE001
        log.warning("kaggle FAILED: %s", exc)
    return items


# ── Tavily web search (Buckets B + C) ───────────────────────────────────────

_DATE_HINT = re.compile(
    r"(deadline|due|closes?|register|registration|submission|apply by|starts?|date|when|"
    r"\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}|\d{4}-\d{2}-\d{2}|"
    r"\b\d{1,2}(:\d{2})? ?(am|pm)\b|\b(utc|gmt|[ecmp][sd]?t|cet|ist)\b)",
    re.IGNORECASE,
)


def date_context(raw: str, limit: int = 600) -> str:
    """Excerpts around date-like phrases, so deadline/event evidence survives truncation."""
    raw = clean_text(raw, 20000)
    out, end = [], -1
    for m in _DATE_HINT.finditer(raw):
        if m.start() < end:
            continue
        a, b = max(0, m.start() - 90), min(len(raw), m.end() + 110)
        out.append(raw[a:b])
        end = b
        if sum(len(x) for x in out) > limit:
            break
    return " … ".join(out)[:limit + 200]


def fetch_tavily(client: httpx.Client) -> list[RawItem]:
    cfg = SOURCES.get("tavily") or {}
    key = os.getenv("TAVILY_API_KEY")
    if not cfg.get("enabled") or not key:
        return []
    items: list[RawItem] = []
    job_ok = _job_filter()
    for q in cfg.get("queries", []):
        body = {
            "query": q["q"],
            "search_depth": "basic",  # 1 credit
            "time_range": q.get("time_range") or cfg.get("time_range", "week"),
            "max_results": cfg.get("max_results", 6),
            "include_raw_content": True,
            "exclude_domains": cfg.get("exclude_domains", []),
        }
        if q.get("include_domains"):
            body["include_domains"] = q["include_domains"]
        try:
            resp = client.post("https://api.tavily.com/search", json=body, headers={"Authorization": f"Bearer {key}"}, timeout=40)
            resp.raise_for_status()
            results = resp.json().get("results", [])
            for r in results:
                if q.get("category") == "job" and not job_ok(r.get("title") or ""):
                    continue  # same seniority/topic filter as the job feeds
                region = q.get("region")
                if region == "DZ" and not is_algerian(r.get("url", ""), r.get("title"), (r.get("raw_content") or r.get("content") or "")[:8000]):
                    continue  # an "Algeria" search result that never mentions Algeria isn't local
                snippet = clean_text(r.get("content"), 500)
                dates = date_context(r.get("raw_content") or "")
                _make(
                    items,
                    title=clean_text(r.get("title"), 300),
                    url=r.get("url", ""),
                    source=_domain_label(r.get("url", "")),
                    published_at=_parse_iso(r.get("published_date")),
                    raw_snippet=f"{snippet} [Date excerpts: {dates}]" if dates else snippet,
                    bucket=q["bucket"],
                    category_hint=q.get("category"),
                    region=region,
                )
            log.info("tavily %-40s %2d results", q["q"][:40], len(results))
        except Exception as exc:  # noqa: BLE001
            log.warning("tavily %r FAILED: %s", q["q"], exc)
    return items


def _domain_label(url: str) -> str:
    host = re.sub(r"^www\.", "", httpx.URL(url).host) if url else "web"
    return {"lu.ma": "Luma", "luma.com": "Luma", "devpost.com": "Devpost", "lablab.ai": "lablab.ai",
            "eventbrite.com": "Eventbrite", "jobs.ashbyhq.com": "Ashby", "jobs.lever.co": "Lever",
            "boards.greenhouse.io": "Greenhouse", "job-boards.greenhouse.io": "Greenhouse",
            "apply.workable.com": "Workable"}.get(host, host)


# ── Jobs: Remotive API + job RSS feeds (Bucket C) ───────────────────────────


def _job_filter():
    cfg = SOURCES.get("jobs") or {}
    inc = re.compile(cfg.get("include", "."), re.IGNORECASE)
    exc = re.compile(cfg.get("exclude", r"^\b$"), re.IGNORECASE)
    return lambda title: bool(inc.search(title)) and not exc.search(title)


def fetch_remotive(client: httpx.Client) -> list[RawItem]:
    cfg = (SOURCES.get("jobs") or {}).get("remotive") or {}
    if not cfg.get("enabled"):
        return []
    keep = _job_filter()
    items: list[RawItem] = []
    try:
        for cat in cfg.get("categories", []):
            resp = client.get("https://remotive.com/api/remote-jobs", params={"category": cat, "limit": 60})
            resp.raise_for_status()
            for j in resp.json().get("jobs", []):
                title = clean_text(j.get("title"), 200)
                if not keep(title):
                    continue
                facts = (
                    f"{j.get('company_name')} — remote ({j.get('candidate_required_location') or 'location not stated'}), "
                    f"{(j.get('job_type') or '').replace('_', ' ')}. "
                    + (f"Salary: {j['salary']}. " if j.get("salary") else "")
                    + (f"Tags: {', '.join(j.get('tags') or [])[:150]}. " if j.get("tags") else "")
                    + clean_text(j.get("description"), 450)
                )
                _make(
                    items,
                    title=f"{title} at {j.get('company_name')}",
                    url=j.get("url", ""),
                    source="Remotive",
                    published_at=_parse_iso(j.get("publication_date")),
                    raw_snippet=facts,
                    bucket="C",
                    category_hint="job",
                )
        log.info("remotive                  %3d items", len(items))
    except Exception as exc:  # noqa: BLE001
        log.warning("remotive FAILED: %s", exc)
    return items


def fetch_job_feeds(client: httpx.Client) -> list[RawItem]:
    keep = _job_filter()
    items: list[RawItem] = []
    for feed in (SOURCES.get("jobs") or {}).get("rss", []):
        for it in _fetch_feed(client, feed["name"], feed["url"]):
            if keep(it.title):
                items.append(it.model_copy(update={"bucket": "C", "category_hint": "job"}))
    return items


# ── Security desk: CISA Known Exploited Vulnerabilities, CTFtime ─────────────


def fetch_cisa_kev(client: httpx.Client) -> list[RawItem]:
    """Vulnerabilities CISA added to its Known Exploited (actively attacked) catalog recently."""
    cfg = SOURCES.get("cisa_kev") or {}
    if not cfg.get("enabled"):
        return []
    items: list[RawItem] = []
    try:
        resp = client.get("https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json")
        resp.raise_for_status()
        since = (datetime.now(timezone.utc) - timedelta(days=cfg.get("window_days", 3))).date().isoformat()
        for v in resp.json().get("vulnerabilities", []):
            if (v.get("dateAdded") or "") < since:
                continue
            ransomware = (v.get("knownRansomwareCampaignUse") or "").lower() == "known"
            facts = [
                f"CISA added {v.get('cveID')} ({v.get('vendorProject')} {v.get('product')}) to its Known Exploited "
                f"Vulnerabilities catalog on {v.get('dateAdded')}: it is being actively exploited.",
                clean_text(v.get("shortDescription"), 400),
                f"Required action: {clean_text(v.get('requiredAction'), 200)}" if v.get("requiredAction") else "",
                f"US federal agencies must remediate by {v.get('dueDate')}." if v.get("dueDate") else "",
                "Known to be used in ransomware campaigns." if ransomware else "",
            ]
            _make(
                items,
                title=f"{v.get('cveID')}: {clean_text(v.get('vulnerabilityName'), 200)}",
                url=f"https://nvd.nist.gov/vuln/detail/{v.get('cveID')}",
                source="CISA KEV",
                published_at=_parse_iso(f"{v.get('dateAdded')}T12:00:00+00:00"),
                raw_snippet=" ".join(f for f in facts if f),
                bucket="A",
                max_age_hours=cfg.get("window_days", 3) * 24,
                signal=10 if ransomware else 0,
            )
        log.info("cisa kev                  %3d items", len(items))
    except Exception as exc:  # noqa: BLE001
        log.warning("cisa kev FAILED: %s", exc)
    return items


def fetch_ctftime(client: httpx.Client) -> list[RawItem]:
    """Upcoming capture-the-flag competitions (CTFtime API): dates and format are structured."""
    cfg = SOURCES.get("ctftime") or {}
    if not cfg.get("enabled"):
        return []
    items: list[RawItem] = []
    now = datetime.now(timezone.utc)
    try:
        resp = client.get(
            "https://ctftime.org/api/v1/events/",
            params={"limit": 100, "start": int(now.timestamp()), "finish": int((now + timedelta(days=cfg.get("days_ahead", 45))).timestamp())},
        )
        resp.raise_for_status()
        for e in resp.json():
            start, finish = _parse_iso(e.get("start")), _parse_iso(e.get("finish"))
            location = (e.get("location") or "").strip()
            onsite = bool(e.get("onsite"))
            dz = onsite and is_algerian("", location)
            if not start or (onsite and not dz):
                continue  # in-person CTFs only when they're in Algeria
            organizers = ", ".join(o.get("name", "") for o in (e.get("organizers") or []) if o.get("name"))
            facts = [
                f"{e.get('format') or 'CTF'} capture-the-flag competition"
                + (f" by {organizers}" if organizers else "") + (f", on site in {location}." if onsite else ", online."),
                f"Starts {start.isoformat()}" + (f", ends {finish.isoformat()}." if finish else "."),
                f"Participation: {e.get('restrictions')}." if e.get("restrictions") else "",
                f"CTFtime rating weight: {e.get('weight')}." if e.get("weight") else "",
                f"Prizes: {clean_text(e.get('prizes'), 150)}." if e.get("prizes") else "",
                clean_text(e.get("description"), 350),
            ]
            _make(
                items,
                title=clean_text(e.get("title"), 200),
                url=e.get("ctftime_url") or e.get("url") or "",
                source="CTFtime",
                published_at=None,  # seen-dedup stops repeats
                raw_snippet=" ".join(f for f in facts if f),
                bucket="B",
                category_hint="hackathon",
                known_event_start=start.isoformat(),
                known_event_format="in_person" if onsite else "online",
                known_location=location or None,
                known_is_remote=not onsite,
                region="DZ" if dz else None,
                signal=int(float(e.get("weight") or 0)),
            )
        log.info("ctftime                   %3d items", len(items))
    except Exception as exc:  # noqa: BLE001
        log.warning("ctftime FAILED: %s", exc)
    return items


# ── Algeria: GDG chapter events, Emploitic jobs (Tavily DZ queries: see fetch_tavily) ──

# A web result counts as Algerian only if its text or address names Algeria or a city there.
ALGERIA_RE = re.compile(
    r"\b(alg[eé]ri[ea]n?s?|alg[eé]rienn?e?s?|alger|algiers|oran|constantine|annaba|blida|s[eé]tif|tlemcen|"
    r"b[eé]ja[iï]a|batna|biskra|ouargla|tizi[ -]ouzou|boumerd[eè]s|sidi[ -]bel[ -]abb[eè]s|gharda[iï]a|"
    r"mostaganem|m'?sila|tiaret|oued smar|bab ezzouar|djelfa|skikda|jijel|chlef|b[eé]char|tamanrasset)\b",
    re.IGNORECASE,
)
_FORMATS = {"IN_PERSON": "in_person", "VIRTUAL": "online", "HYBRID": "hybrid"}


def is_algerian(url: str, *texts: str) -> bool:
    host = re.sub(r"^https?://", "", url or "").split("/")[0].lower()
    return host.endswith(".dz") or any(ALGERIA_RE.search(t or "") for t in texts)


def _algeria_cfg() -> dict:
    cfg = SOURCES.get("algeria") or {}
    return cfg if cfg.get("enabled") else {}


def fetch_gdg_algeria(client: httpx.Client) -> list[RawItem]:
    """Upcoming events of Google Developer Group chapters in Algeria (Bevy API)."""
    cfg = _algeria_cfg()
    if not cfg:
        return []
    items: list[RawItem] = []
    now = datetime.now(timezone.utc)
    horizon = now + timedelta(days=cfg.get("gdg_days_ahead", 120))
    for chapter, chapter_id in (cfg.get("gdg_chapters") or {}).items():
        try:
            resp = client.get("https://gdg.community.dev/api/event/", params={"chapter": chapter_id, "ordering": "-start_date"})
            resp.raise_for_status()
            for ev in resp.json().get("results", []):
                start, end = _parse_iso(ev.get("start_date")), _parse_iso(ev.get("end_date"))
                if not start or (end or start) < now or start > horizon or ev.get("is_hidden") or ev.get("is_test"):
                    continue
                d = client.get(f"https://gdg.community.dev/api/event/{ev['id']}/")
                d.raise_for_status()
                d = d.json()
                tags = [str(t) for t in (d.get("tags") or [])]
                fmt = _FORMATS.get((d.get("audience_type") or "").upper())
                where = ", ".join(x for x in (d.get("venue_name"), d.get("venue_city")) if x) or None
                facts = [
                    f"{chapter} event ({d.get('event_type_title') or 'event'}), Algeria.",
                    f"Starts {start.isoformat()}" + (f", ends {end.isoformat()}." if end else "."),
                    f"Format: {fmt.replace('_', '-')}." if fmt else "",
                    f"Venue: {where}." if where else "",
                    f"Tags: {', '.join(tags)}." if tags else "",
                    clean_text(d.get("description_short"), 200),
                    clean_text(d.get("description"), 500),
                ]
                is_hack = any(re.search(r"hackathon|competition|contest|challenge", t, re.I) for t in tags + [ev.get("title") or ""])
                _make(
                    items,
                    title=clean_text(ev.get("title"), 300),
                    url=ev.get("url") or "",
                    source=chapter,
                    published_at=None,  # the API has no publish date; seen-dedup stops repeats
                    raw_snippet=" ".join(f for f in facts if f),
                    bucket="B" if is_hack else "C",
                    category_hint="hackathon" if is_hack else "webinar",
                    region="DZ",
                    known_event_start=start.isoformat(),
                    known_event_format=fmt,
                    known_location=d.get("venue_city") or None,
                    known_is_remote=True if fmt == "online" else (False if fmt == "in_person" else None),
                )
        except Exception as exc:  # noqa: BLE001
            log.warning("gdg %s FAILED: %s", chapter, exc)
    log.info("gdg algeria               %3d items", len(items))
    return items


def _slug(text: str) -> str:
    text = unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def emploitic_level(labels: list[str]) -> str | None:
    text = " ".join(labels).lower()
    if re.search(r"stagi|[eé]tudiant|\bstage\b", text):
        return "internship"
    if re.search(r"d[eé]butant|junior", text):
        return "entry"
    if re.search(r"manager|responsable|cadre sup|direct|senior|chef", text):
        return "senior"
    if re.search(r"confirm|exp[eé]riment", text):
        return "mid"
    return None


def emploitic_city(label: str) -> str:
    """'Ouled Fayet, Daïra Cheraga, Alger, Algérie' → 'Ouled Fayet, Alger' (place + wilaya)."""
    parts = [p.strip() for p in label.split(",") if p.strip() and not re.fullmatch(r"alg[eé]rie|algeria", p.strip(), re.I)]
    parts = [p for p in parts if not p.lower().startswith(("daïra", "daira"))] or parts
    return ", ".join(dict.fromkeys([parts[0], parts[-1]])) if parts else "Algeria"


def emploitic_job_url(job: dict, page_html: str = "") -> str:
    """The job's page: the link Emploitic itself renders, else the same pattern rebuilt:
    /entreprises/<company>/offres-d-emploi/<sector>/<alias> (anonymous posts: no company part)."""
    alias = job.get("alias") or ""
    if not alias:
        return ""
    m = re.search(r'href="((?:/entreprises/[a-z0-9-]+)?/offres-d-emploi/[a-z0-9-]+/' + re.escape(alias) + r')"', page_html)
    if m:
        return "https://emploitic.com" + m.group(1)
    company = job.get("company") or {}
    sector = _slug((company.get("sector") or {}).get("label") or "")
    if not sector:
        return ""
    prefix = "" if job.get("isAnonymous") or not company.get("alias") else f"/entreprises/{company['alias']}"
    return f"https://emploitic.com{prefix}/offres-d-emploi/{sector}/{alias}"


def fetch_emploitic(client: httpx.Client) -> list[RawItem]:
    """Data / AI jobs in Algeria from Emploitic's public search pages (robots.txt allows them)."""
    cfg = (_algeria_cfg().get("emploitic") or {})
    if not cfg.get("enabled"):
        return []
    keep = _job_filter()
    items: list[RawItem] = []
    seen: set[str] = set()
    for term in cfg.get("searches", []):
        try:
            resp = client.get("https://emploitic.com/offres-d-emploi", params={"search": term})
            resp.raise_for_status()
            m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', resp.text, re.S)
            jobs = (((json.loads(m.group(1)) if m else {}).get("props") or {}).get("pageProps") or {}).get("searchResult", {}).get("data") or []
            for j in jobs:
                title = clean_text(j.get("title"), 200)
                if j.get("id") in seen or not keep(title):
                    continue
                seen.add(j.get("id"))
                url = emploitic_job_url(j, resp.text)
                company = None if j.get("isAnonymous") else ((j.get("company") or {}).get("name") or None)
                city = emploitic_city((j.get("location") or [{}])[0].get("label") or "")
                labels = lambda k: [x.get("label", "") for x in (j.get(k) or [])]
                mode = j.get("workMode") or ""
                facts = [
                    f"{company or 'Confidential company'} — {city}, Algeria. Work mode: {mode or 'not stated'}.",
                    f"Contract: {', '.join(labels('contractType'))}." if j.get("contractType") else "",
                    f"Level: {', '.join(labels('jobLevel'))}. Experience: {', '.join(labels('experienceYears'))}." if j.get("jobLevel") else "",
                    f"Education: {', '.join(labels('educationLevel'))}." if j.get("educationLevel") else "",
                    clean_text(j.get("description"), 500),
                ]
                _make(
                    items,
                    title=f"{title} at {company}" if company else title,
                    url=url,
                    source="Emploitic",
                    published_at=_parse_iso(j.get("publishedAt")),
                    raw_snippet=" ".join(f for f in facts if f),
                    bucket="C",
                    category_hint="job",
                    max_age_hours=cfg.get("max_age_days", 14) * 24,
                    region="DZ",
                    known_company=company,
                    known_location=f"{city}, Algeria",
                    known_job_level=emploitic_level(labels("jobLevel")),
                    known_is_remote=True if mode == "remote" else (False if mode == "onsite" else None),
                )
        except Exception as exc:  # noqa: BLE001
            log.warning("emploitic %r FAILED: %s", term, exc)
    log.info("emploitic                 %3d items", len(items))
    return items


# ── Tools & Resources: HF models/datasets, new GitHub repos, Kaggle datasets ──


def _resources_cfg() -> dict:
    return SOURCES.get("resources") or {}


def _resource_window() -> int:
    return int(_resources_cfg().get("window_days", 21)) * 24


_FRONTMATTER = re.compile(r"^---.*?---", re.DOTALL)
_MD_NOISE = re.compile(r"!\[[^\]]*\]\([^)]*\)|<[^>]+>|\[([^\]]*)\]\([^)]*\)|[#*`>|]+")


def readme_intro(markdown: str, limit: int = 600) -> str:
    """First prose of a model card: drop YAML front-matter, images, HTML, link targets, markup."""
    text = _FRONTMATTER.sub("", markdown, count=1)
    text = _MD_NOISE.sub(lambda m: m.group(1) or " ", text)
    return clean_text(text, limit)


def fetch_hf_models(client: httpx.Client) -> list[RawItem]:
    cfg = _resources_cfg().get("hf_models") or {}
    if not cfg.get("enabled"):
        return []
    items: list[RawItem] = []
    skip = re.compile(cfg.get("skip_pattern", r"^$"), re.IGNORECASE)
    try:
        resp = client.get("https://huggingface.co/api/models", params={"sort": "trendingScore", "limit": cfg.get("limit", 30)})
        resp.raise_for_status()
        models = [m for m in resp.json() if int(m.get("likes") or 0) >= cfg.get("min_likes", 0) and not skip.search(m.get("id", ""))]
        for rank, m in enumerate(models):
            readme = ""
            if rank < cfg.get("readme_top", 10):
                try:
                    r = client.get(f"https://huggingface.co/{m['id']}/raw/main/README.md", timeout=10)
                    if r.status_code == 200:
                        readme = readme_intro(r.text)
                except httpx.HTTPError:
                    pass  # gated or slow card: the tags below still describe it
            tags = [t for t in (m.get("tags") or []) if ":" not in t][:8]
            facts = (
                f"Open model on Hugging Face: {m.get('pipeline_tag') or 'model'}"
                + (f", library {m['library_name']}" if m.get("library_name") else "")
                + f". {m.get('likes', 0)} likes, {m.get('downloads', 0)} downloads this month."
                + (f" Tags: {', '.join(tags)}." if tags else "")
            )
            _make(
                items,
                title=m["id"],
                url=f"https://huggingface.co/{m['id']}",
                source="HF Models",
                published_at=_parse_iso(m.get("createdAt")),
                raw_snippet=f"{facts} {readme}".strip(),
                bucket="A",
                category_hint="resource",
                signal=int(m.get("likes") or 0),
                max_age_hours=_resource_window(),
            )
        log.info("hf trending models        %3d items", len(items))
    except Exception as exc:  # noqa: BLE001
        log.warning("hf trending models FAILED: %s", exc)
    return items


def fetch_hf_datasets(client: httpx.Client) -> list[RawItem]:
    cfg = _resources_cfg().get("hf_datasets") or {}
    if not cfg.get("enabled"):
        return []
    items: list[RawItem] = []
    try:
        resp = client.get("https://huggingface.co/api/datasets", params={"sort": "trendingScore", "limit": cfg.get("limit", 20)})
        resp.raise_for_status()
        for d in resp.json():
            if int(d.get("likes") or 0) < cfg.get("min_likes", 0):
                continue
            _make(
                items,
                title=d["id"],
                url=f"https://huggingface.co/datasets/{d['id']}",
                source="HF Datasets",
                published_at=_parse_iso(d.get("createdAt")),
                raw_snippet=f"Dataset on Hugging Face. {d.get('likes', 0)} likes, {d.get('downloads', 0)} downloads. "
                + readme_intro(d.get("description") or "", 600),
                bucket="A",
                category_hint="resource",
                signal=int(d.get("likes") or 0),
                max_age_hours=_resource_window(),
            )
        log.info("hf trending datasets      %3d items", len(items))
    except Exception as exc:  # noqa: BLE001
        log.warning("hf trending datasets FAILED: %s", exc)
    return items


def fetch_github_repos(client: httpx.Client) -> list[RawItem]:
    cfg = _resources_cfg().get("github") or {}
    if not cfg.get("enabled"):
        return []
    items: list[RawItem] = []
    seen: set[str] = set()
    since = (datetime.now(timezone.utc) - timedelta(days=cfg.get("created_within_days", 14))).date().isoformat()
    headers = {"Accept": "application/vnd.github+json"}
    if os.getenv("GITHUB_TOKEN"):
        headers["Authorization"] = f"Bearer {os.environ['GITHUB_TOKEN']}"
    for topic in cfg.get("topics", []):
        try:
            resp = client.get(
                "https://api.github.com/search/repositories",
                params={"q": f"topic:{topic} created:>{since} stars:>={cfg.get('min_stars', 50)}", "sort": "stars",
                        "order": "desc", "per_page": cfg.get("per_topic", 8)},
                headers=headers,
            )
            resp.raise_for_status()
            for r in resp.json().get("items", []):
                if r["full_name"] in seen or r.get("fork") or r.get("archived") or not r.get("description"):
                    continue
                seen.add(r["full_name"])
                _make(
                    items,
                    title=r["full_name"],
                    url=r["html_url"],
                    source="GitHub",
                    published_at=_parse_iso(r.get("created_at")),
                    raw_snippet=(
                        f"New open-source repository ({r.get('language') or 'language not stated'}), "
                        f"{r.get('stargazers_count', 0)} stars since {r.get('created_at', '')[:10]}. "
                        f"Topics: {', '.join((r.get('topics') or [])[:8])}. {clean_text(r.get('description'), 400)}"
                    ),
                    bucket="A",
                    category_hint="resource",
                    signal=int(r.get("stargazers_count") or 0),
                    max_age_hours=_resource_window(),
                )
        except Exception as exc:  # noqa: BLE001
            log.warning("github topic:%s FAILED: %s", topic, exc)
    log.info("github new repos          %3d items", len(items))
    return items


def fetch_kaggle_datasets(client: httpx.Client) -> list[RawItem]:
    cfg = _resources_cfg().get("kaggle_datasets") or {}
    auth = _kaggle_auth()
    if not cfg.get("enabled") or not auth:
        return []
    items: list[RawItem] = []
    try:
        resp = client.get("https://www.kaggle.com/api/v1/datasets/list", params={"sortBy": "hottest", "page": 1}, **auth)
        resp.raise_for_status()
        for d in resp.json()[: cfg.get("limit", 15)]:
            _make(
                items,
                title=clean_text(d.get("title"), 200),
                url=d.get("url") or f"https://www.kaggle.com/datasets/{d.get('ref')}",
                source="Kaggle Datasets",
                published_at=_parse_iso(d.get("lastUpdated")),
                raw_snippet=(
                    f"Kaggle dataset by {d.get('creatorName') or d.get('ownerName') or 'a Kaggle user'}. "
                    f"{d.get('voteCount', 0)} votes, {d.get('downloadCount', 0)} downloads, "
                    f"usability {float(d.get('usabilityRating') or 0):.1f}/1. "
                    f"{clean_text(d.get('subtitle'), 200)} {clean_text(d.get('description'), 400)}"
                ),
                bucket="A",
                category_hint="resource",
                signal=int(d.get("voteCount") or 0),
                max_age_hours=_resource_window(),
            )
        log.info("kaggle datasets           %3d items", len(items))
    except Exception as exc:  # noqa: BLE001
        log.warning("kaggle datasets FAILED: %s", exc)
    return items


# ── Entry point ─────────────────────────────────────────────────────────────

FETCHERS = {
    "rss": fetch_rss,
    "arxiv": fetch_arxiv,
    "hf_daily_papers": fetch_hf_daily_papers,
    "hackernews": fetch_hackernews,
    "kaggle": fetch_kaggle,
    "tavily": fetch_tavily,
    "remotive": fetch_remotive,
    "job_feeds": fetch_job_feeds,
    "hf_models": fetch_hf_models,
    "hf_datasets": fetch_hf_datasets,
    "github": fetch_github_repos,
    "kaggle_datasets": fetch_kaggle_datasets,
    "gdg_algeria": fetch_gdg_algeria,
    "emploitic": fetch_emploitic,
    "cisa_kev": fetch_cisa_kev,
    "ctftime": fetch_ctftime,
}


def ingest_all() -> list[RawItem]:
    with _client() as client, ThreadPoolExecutor(max_workers=len(FETCHERS)) as pool:
        futures = {name: pool.submit(fn, client) for name, fn in FETCHERS.items()}
        items = [item for f in futures.values() for item in f.result()]
    log.info("ingested %d raw items total", len(items))
    return items

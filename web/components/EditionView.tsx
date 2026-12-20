import Link from "next/link";
import {
  getEdition,
  getEditionNav,
  getLiveBoards,
  getRecentResearch,
  getUrgentDeadlines,
  todayUTC,
  type Article,
} from "@/lib/data";
import { DESKS, deskEdition, deskHome, type DeskKey } from "@/lib/desks";
import { longDate } from "@/lib/format";
import ArticleCard, { type Stamp } from "./ArticleCard";
import DeadlineBanner from "./DeadlineBanner";
import FrontPageHero from "./FrontPageHero";
import JobsSection from "./JobsSection";
import Masthead, { type IndexEntry } from "./Masthead";
import { EmptyNote, StoryGrid, type Tone } from "./Section";
import { pullQuotesFor } from "./PullQuote";
import RegionSwitch from "./RegionSwitch";
import WebinarList from "./WebinarList";

/** On today's page, top research up to this many stories with the week's best (dated). */
const MIN_RESEARCH = 6;

/**
 * A full edition laid out like a broadsheet: masthead + index, urgent deadlines, the front
 * page, then only the sections that have stories (no empty headings, no holes).
 *
 * Today's page (no `date`) is a living paper: hackathons, jobs and events come from running
 * boards (still open / recent), and thin research is topped up with the week's best. Anything
 * found today is badged "New". A past edition (`date`) shows exactly what that day published.
 */
export default async function EditionView({ date, desk = "ds" }: { date?: string; desk?: DeskKey }) {
  const live = !date;
  const D = DESKS[desk];
  // Today's page: the running boards, plus the Algeria boards for each section's toggle
  // (fetched separately so an Algerian item past the board's cap still shows when filtered).
  const [result, nav, urgent, boards, dzBoards] = await Promise.all([
    getEdition(date, desk),
    getEditionNav(desk),
    getUrgentDeadlines(7, desk),
    live ? getLiveBoards(undefined, desk) : Promise.resolve(null),
    live ? getLiveBoards("dz", desk) : Promise.resolve(null),
  ]);
  const today = todayUTC();

  if (!result) return <NoEdition date={date} nav={nav.dates} desk={desk} />;
  const { edition, articles } = result;
  const byScore = (a: Article, b: Article) => (b.relevance_score ?? 0) - (a.relevance_score ?? 0);
  const stampOf = (a: Article): Stamp | undefined => (live ? (a.edition_date === edition.edition_date ? "new" : "dated") : undefined);

  // A quiet day can have no front page at all: promote the day's best stories instead,
  // so the paper never opens straight onto section headings.
  let front = articles.filter((a) => a.category === "front_page");
  if (front.length === 0) {
    front = articles.filter((a) => a.category === "research" || a.category === "resource").sort(byScore).slice(0, 3);
  }
  const onFront = new Set(front.map((a) => a.id));
  const by = (c: Article["category"]) => articles.filter((a) => a.category === c && !onFront.has(a.id));
  const inDz = (items: Article[]) => items.filter((a) => a.region === "DZ");

  // Every section carries two renderings: everything, and only Algeria (its own toggle picks).
  type Built = { id: string; label: string; title: string; tone: Tone; items: Article[]; local: Article[]; body: React.ReactNode; localBody: React.ReactNode };
  const sections: Built[] = [];
  const add = (
    id: string,
    label: string,
    title: string,
    tone: Tone,
    items: Article[],
    body: (items: Article[]) => React.ReactNode,
    local: Article[] = inDz(items),
  ) => {
    if (items.length || local.length) {
      sections.push({
        id, label, title, tone, items, local,
        body: items.length ? body(items) : <EmptyNote>Nothing here today.</EmptyNote>,
        localBody: local.length ? body(local) : null,
      });
    }
  };
  // Only stamp items on boards/backfill: today's own news needs no "New" badge.
  const columns = (items: Article[], stamped = false) => (
    <StoryGrid pullQuotes={pullQuotesFor(items)}>
      {items.map((a) => (
        <ArticleCard key={a.id} article={a} today={today} stamp={stamped ? stampOf(a) : undefined} />
      ))}
    </StoryGrid>
  );

  let research = by("research");
  if (live && research.length < MIN_RESEARCH) {
    const extra = await getRecentResearch(edition.edition_date, MIN_RESEARCH - research.length, articles.map((a) => a.id), desk);
    research = [...research, ...extra];
  }
  const researchHasOlder = research.some((a) => a.edition_date !== edition.edition_date);

  const S = D.sections;
  add("research", S.research.label, S.research.title, "research", research, (items) => columns(items, researchHasOlder));
  add("resources", S.resource.label, S.resource.title, "resource", by("resource"), (items) => columns(items));
  const byDeadline = (a: Article, b: Article) => (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999");
  add("hackathons", S.hackathon.label, S.hackathon.title, "hackathon",
    boards ? boards.hackathons : by("hackathon").sort(byDeadline),
    (items) => columns(items, live),
    dzBoards ? dzBoards.hackathons : undefined);
  add("jobs", S.job.label, S.job.title, "job", boards ? boards.jobs : by("job"),
    (items) => <JobsSection jobs={items} today={today} newOn={live ? edition.edition_date : undefined} />,
    dzBoards ? dzBoards.jobs : undefined);
  add("webinars", S.webinar.label, S.webinar.title, "webinar", boards ? boards.webinars : by("webinar"),
    (items) => <WebinarList events={items} today={today} />,
    dzBoards ? dzBoards.webinars : undefined);
  const frontLocal = inDz(front);

  const index: IndexEntry[] = [
    ...(front.length ? [{ id: "front", label: "Front page", count: front.length }] : []),
    ...sections.map((s) => ({ id: s.id, label: s.label, count: s.items.length })),
  ];

  return (
    <>
      <Masthead
        desk={desk}
        edition={edition}
        nav={nav}
        index={index}
        storyCount={front.length + sections.reduce((n, s) => n + s.items.length, 0)}
        closingSoon={urgent.length}
      />
      <DeadlineBanner articles={urgent} today={today} />
      {front.length > 0 && (
        <RegionSwitch
          id="front-switch"
          title="Front page"
          bare
          all={<FrontPageHero articles={front} today={today} />}
          allCount={front.length}
          local={frontLocal.length ? <FrontPageHero articles={frontLocal} today={today} /> : null}
          localCount={frontLocal.length}
        />
      )}
      {sections.map((s) => (
        <RegionSwitch
          key={s.id}
          id={s.id}
          title={s.title}
          tone={s.tone}
          all={s.body}
          allCount={s.items.length}
          local={s.localBody}
          localCount={s.local.length}
        />
      ))}
      {articles.length === 0 && <EmptyNote>No stories cleared the bar in this edition.</EmptyNote>}
    </>
  );
}

function NoEdition({ date, nav, desk }: { date?: string; nav: string[]; desk: DeskKey }) {
  if (nav.length === 0) {
    const cmd = desk === "ds" ? "python -m pipeline.main" : `python -m pipeline.main --desk ${desk}`;
    return (
      <div className="mx-auto mt-24 max-w-xl text-center">
        <h1 className="font-serif text-3xl font-semibold text-ink">No editions yet</h1>
        <p className="mt-3 text-muted">
          The first {DESKS[desk].title.replace(/^The /, "")} comes out with the next morning run
          (<code className="font-mono text-sm">{cmd}</code>).
        </p>
      </div>
    );
  }
  // Nearest editions around the requested date (nav is newest-first).
  const before = date ? nav.find((d) => d < date) : undefined;
  const after = date ? [...nav].reverse().find((d) => d > date) : undefined;
  return (
    <div className="mx-auto mt-24 max-w-xl text-center">
      <h1 className="text-balance font-serif text-3xl font-semibold text-ink">No edition {date ? `for ${longDate(date)}` : "found"}</h1>
      <p className="mt-4 flex justify-center gap-6 font-sans text-sm">
        {before && (
          <Link className="text-link underline" href={deskEdition(desk, before)}>
            ← {longDate(before)}
          </Link>
        )}
        {after && (
          <Link className="text-link underline" href={after === nav[0] ? deskHome(desk) : deskEdition(desk, after)}>
            {longDate(after)} →
          </Link>
        )}
      </p>
    </div>
  );
}

export function EditionSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading edition" className="animate-pulse pt-6">
      <div className="h-4 border-b border-rule" />
      <div className="mx-auto mt-6 h-14 w-3/4 rounded bg-chip" />
      <div className="mx-auto mt-4 h-6 w-1/2 rounded bg-chip" />
      <div className="mt-10 grid gap-8 lg:grid-cols-3">
        <div className="h-64 rounded bg-chip lg:col-span-2" />
        <div className="h-64 rounded bg-chip" />
      </div>
    </div>
  );
}

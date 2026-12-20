import Link from "next/link";
import { REGIONS, type RegionKey } from "@/lib/data";

/**
 * "Everywhere · Algeria" switch above the opportunity sections (hackathons, jobs, events).
 * Plain links (no client JS): the server re-renders those sections from the regional boards,
 * so a filtered list is complete rather than a hidden subset of a capped one.
 */
export default function RegionFilter({
  basePath,
  active,
  counts,
}: {
  basePath: string; // "/" or "/edition/2026-12-20"
  active?: RegionKey;
  counts: Partial<Record<RegionKey, number>>;
}) {
  const pill = (selected: boolean) =>
    `rounded-full border px-3.5 py-1.5 font-sans text-[0.8125rem] font-medium transition-colors ${
      selected ? "border-ink bg-ink text-paper" : "border-rule text-muted hover:border-rule-strong/60 hover:text-ink"
    }`;
  return (
    <nav id="opportunities" aria-label="Filter opportunities by place" className="mt-14 flex scroll-mt-24 flex-wrap items-center gap-2">
      <span className="kicker mr-1 text-kicker">Opportunities</span>
      <Link href={`${basePath}#opportunities`} scroll={false} aria-current={!active ? "page" : undefined} className={pill(!active)}>
        Everywhere
      </Link>
      {(Object.keys(REGIONS) as RegionKey[]).map((key) => (
        <Link
          key={key}
          href={`${basePath}?where=${key}#opportunities`}
          scroll={false}
          aria-current={active === key ? "page" : undefined}
          className={pill(active === key)}
        >
          {REGIONS[key].label}
          <span className="ml-1 tabular-nums opacity-60">{counts[key] ?? 0}</span>
        </Link>
      ))}
    </nav>
  );
}

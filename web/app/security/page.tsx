import type { Metadata } from "next";
import { Suspense } from "react";
import EditionView, { EditionSkeleton } from "@/components/EditionView";
import { parseRegion } from "@/lib/data";

export const metadata: Metadata = {
  title: "The Security & Networks Newspaper",
  description: "A daily, no-hype briefing on cybersecurity and networking: exploited vulnerabilities, research, CTFs, jobs and events.",
};

/** Today's Security & Networks edition. `?where=dz` shows only Algerian CTFs, jobs and events. */
export default function SecurityToday({ searchParams }: PageProps<"/security">) {
  return (
    <Suspense fallback={<EditionSkeleton />}>
      <TodayForParams searchParams={searchParams} />
    </Suspense>
  );
}

async function TodayForParams({ searchParams }: { searchParams: PageProps<"/security">["searchParams"] }) {
  const { where } = await searchParams;
  return <EditionView desk="security" where={parseRegion(where)} />;
}

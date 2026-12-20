import { Suspense } from "react";
import EditionView, { EditionSkeleton } from "@/components/EditionView";
import { parseRegion } from "@/lib/data";

/** Today's (latest) edition. `?where=dz` shows only Algerian hackathons, jobs and events. */
export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<EditionSkeleton />}>
      <TodayForParams searchParams={searchParams} />
    </Suspense>
  );
}

async function TodayForParams({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const { where } = await searchParams;
  return <EditionView where={parseRegion(where)} />;
}

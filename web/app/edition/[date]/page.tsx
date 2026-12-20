import { notFound } from "next/navigation";
import { Suspense } from "react";
import EditionView, { EditionSkeleton } from "@/components/EditionView";
import { parseRegion } from "@/lib/data";

export default function EditionPage({ params, searchParams }: PageProps<"/edition/[date]">) {
  return (
    <Suspense fallback={<EditionSkeleton />}>
      <EditionForParams params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function EditionForParams({
  params,
  searchParams,
}: {
  params: PageProps<"/edition/[date]">["params"];
  searchParams: PageProps<"/edition/[date]">["searchParams"];
}) {
  const [{ date }, { where }] = await Promise.all([params, searchParams]);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) notFound();
  return <EditionView date={date} where={parseRegion(where)} />;
}

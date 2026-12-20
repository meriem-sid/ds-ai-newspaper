import { Suspense } from "react";
import EditionView, { EditionSkeleton } from "@/components/EditionView";

/** Today's (latest) edition. Each section has its own Everywhere | Algeria toggle. */
export default function Home() {
  return (
    <Suspense fallback={<EditionSkeleton />}>
      <EditionView />
    </Suspense>
  );
}

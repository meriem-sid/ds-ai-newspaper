import type { Metadata } from "next";
import { Suspense } from "react";
import EditionView, { EditionSkeleton } from "@/components/EditionView";

export const metadata: Metadata = {
  title: "The Security & Networks Newspaper",
  description: "A daily, no-hype briefing on cybersecurity and networking: exploited vulnerabilities, research, CTFs, jobs and events.",
};

/** Today's Security & Networks edition. Each section has its own Everywhere | Algeria toggle. */
export default function SecurityToday() {
  return (
    <Suspense fallback={<EditionSkeleton />}>
      <EditionView desk="security" />
    </Suspense>
  );
}

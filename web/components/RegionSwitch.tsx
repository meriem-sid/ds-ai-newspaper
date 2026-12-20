"use client";

import { useState } from "react";
import { SectionHeading, type Tone } from "./Section";

/**
 * A section with its own "Everywhere | Algeria" toggle in the heading. Both lists are
 * rendered on the server; the toggle only chooses which one shows, so switching is instant
 * and each section is filtered on its own. "Algeria 0" stays visible but can't be picked.
 */
export default function RegionSwitch({
  id,
  title,
  tone,
  all,
  allCount,
  local,
  localCount,
  bare = false,
}: {
  id: string;
  title: string;
  tone?: Tone;
  all: React.ReactNode;
  allCount: number;
  local: React.ReactNode;
  localCount: number;
  bare?: boolean; // front page: no heading, just the toggle above the stories
}) {
  const [dz, setDz] = useState(false);
  const toggle = <Toggle dz={dz} setDz={setDz} localCount={localCount} label={title} />;
  const body = dz ? local : all;

  if (bare) {
    return (
      <div>
        <div className="mt-6 flex justify-end">{toggle}</div>
        {body}
      </div>
    );
  }
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="mt-12 scroll-mt-20 sm:mt-14">
      <SectionHeading id={`${id}-heading`} title={title} tone={tone} count={dz ? localCount : allCount} aside={toggle} />
      {body}
    </section>
  );
}

function Toggle({ dz, setDz, localCount, label }: { dz: boolean; setDz: (v: boolean) => void; localCount: number; label: string }) {
  const none = localCount === 0;
  const pill = (on: boolean, disabled = false) =>
    `rounded-full px-3 py-1 font-sans text-[0.78rem] font-medium transition-colors ${
      on ? "bg-ink text-paper" : disabled ? "cursor-default text-muted/50" : "text-muted hover:text-ink"
    }`;
  return (
    <div role="group" aria-label={`Show ${label} from`} className="flex items-center rounded-full border border-rule p-0.5">
      <button type="button" aria-pressed={!dz} onClick={() => setDz(false)} className={pill(!dz)}>
        Everywhere
      </button>
      <button
        type="button"
        aria-pressed={dz}
        aria-disabled={none}
        title={none ? "Nothing from Algeria in this section today" : undefined}
        onClick={() => !none && setDz(true)}
        className={pill(dz, none)}
      >
        Algeria <span className="tabular-nums opacity-60">{localCount}</span>
      </button>
    </div>
  );
}

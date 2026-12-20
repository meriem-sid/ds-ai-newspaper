"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { DESK_KEYS, DESKS, deskHome, deskOfPath, type DeskKey } from "@/lib/desks";

/** The brand slot doubles as the desk switch: "DS & AI · Security", current paper in ink. */
export default function DeskSwitch() {
  const path = usePathname() ?? "/";
  // Pages outside a desk (saved, archive, games…) keep DS & AI as the "home" paper.
  return <DeskList active={deskOfPath(path)} />;
}

/** Same links before the URL is read (Suspense fallback): nothing highlighted yet. */
export function DeskSwitchFallback() {
  return <DeskList active={null} />;
}

function DeskList({ active }: { active: DeskKey | null }) {
  return (
    <div className="flex items-baseline gap-1.5 whitespace-nowrap font-serif sm:gap-2" aria-label="Papers">
      {DESK_KEYS.map((key, i) => (
        <span key={key} className="flex items-baseline gap-1.5 sm:gap-2">
          {i > 0 && (
            <span aria-hidden className="text-rule-strong/40">
              ·
            </span>
          )}
          <Link
            href={deskHome(key)}
            aria-current={active === key ? "page" : undefined}
            className={`text-[0.95rem] tracking-tight transition-colors sm:text-lg ${
              active === key ? "font-semibold text-ink" : "font-normal text-muted hover:text-ink"
            }`}
          >
            {DESKS[key].short}
          </Link>
        </span>
      ))}
    </div>
  );
}

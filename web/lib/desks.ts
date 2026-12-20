/**
 * The site's desks: separate daily papers sharing one design, archive, bookmarks and games.
 * Keys match the pipeline's `--desk` (and the `editions.desk` column). Safe on server and client.
 */
export type DeskKey = "ds" | "security";

type SectionKey = "research" | "resource" | "hackathon" | "job" | "webinar";

export type Desk = {
  key: DeskKey;
  short: string; // header switch
  title: string; // nameplate
  tagline: string;
  base: string; // URL prefix: "" for the default desk
  dateline: string;
  sections: Record<SectionKey, { title: string; label: string }>; // section heading, index label
};

export const DESKS: Record<DeskKey, Desk> = {
  ds: {
    key: "ds",
    short: "DS & AI",
    title: "The Data Science & AI Newspaper",
    tagline: "High signal · Zero hype",
    base: "",
    dateline: "Research · Releases · Hackathons · Jobs · Events",
    sections: {
      research: { title: "Research & Deep Dives", label: "Research" },
      resource: { title: "Tools & Resources", label: "Tools" },
      hackathon: { title: "Hackathons & Competitions", label: "Hackathons" },
      job: { title: "Jobs", label: "Jobs" },
      webinar: { title: "Webinars & Events", label: "Events" },
    },
  },
  security: {
    key: "security",
    short: "Security",
    title: "The Security & Networks Newspaper",
    tagline: "Patch notes for your career",
    base: "/security",
    dateline: "Vulnerabilities · Research · CTFs · Jobs · Events",
    sections: {
      research: { title: "Vulnerabilities & Research", label: "Research" },
      resource: { title: "Tools & Labs", label: "Tools" },
      hackathon: { title: "CTFs & Competitions", label: "CTFs" },
      job: { title: "Jobs", label: "Jobs" },
      webinar: { title: "Workshops & Events", label: "Events" },
    },
  },
};

export const DESK_KEYS = Object.keys(DESKS) as DeskKey[];

/** Today's page for a desk ("/" or "/security"). */
export const deskHome = (desk: DeskKey) => DESKS[desk].base || "/";

/** A past edition's page for a desk. */
export const deskEdition = (desk: DeskKey, date: string) => `${DESKS[desk].base}/edition/${date}`;

/** Which desk a URL path belongs to. */
export const deskOfPath = (path: string): DeskKey => (path === "/security" || path.startsWith("/security/") ? "security" : "ds");

/** Personal look of the app. Saved with the staff record, so it follows the person to every device. */

export const LOOKS = {
  loop: { brand: "#0400ff", brandDark: "#5b63ff", canvas: "#e5e4e0", card: "#faf9f6" },
  leaf: { brand: "#0f6b45", brandDark: "#1c7f55", canvas: "#e0e6de", card: "#f8faf5" },
  sea: { brand: "#0b6275", brandDark: "#147a91", canvas: "#dfe7e9", card: "#f7fafa" },
  plum: { brand: "#7a1f6b", brandDark: "#a846a0", canvas: "#e9e2e7", card: "#fbf8fa" },
  clay: { brand: "#a8321c", brandDark: "#bd4a32", canvas: "#ebe2da", card: "#fcf9f5" },
  ink: { brand: "#1d1d1d", brandDark: "#6a6a72", canvas: "#e8e8e6", card: "#fafafa" },
} as const;

export type LookName = keyof typeof LOOKS;
export const LOOK_NAMES = Object.keys(LOOKS) as LookName[];
export const MODES = ["light", "dark", "auto"] as const;
export const TITLES = ["tall", "plain"] as const;
export const MOTIONS = ["full", "calm"] as const;
export const PICTURES = ["initials", "flower", "sun", "leaf", "bird", "book", "star", "mountain"] as const;

export interface Look {
  look: LookName;
  mode: (typeof MODES)[number];
  titles: (typeof TITLES)[number];
  motion: (typeof MOTIONS)[number];
  picture: (typeof PICTURES)[number];
}

export const DEFAULT_LOOK: Look = { look: "loop", mode: "light", titles: "tall", motion: "full", picture: "initials" };

const oneOf = <T extends string>(list: readonly T[], v: unknown, fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);

/** Reads the saved cell. Anything unknown or damaged falls back to the default, never an error. */
export function parseLook(cell: unknown): Look {
  let raw: Record<string, unknown> = {};
  try {
    const v: unknown = JSON.parse(String(cell || "{}"));
    if (v && typeof v === "object") raw = v as Record<string, unknown>;
  } catch {
    // keep the defaults
  }
  return {
    look: oneOf(LOOK_NAMES, raw.look, DEFAULT_LOOK.look),
    mode: oneOf(MODES, raw.mode, DEFAULT_LOOK.mode),
    titles: oneOf(TITLES, raw.titles, DEFAULT_LOOK.titles),
    motion: oneOf(MOTIONS, raw.motion, DEFAULT_LOOK.motion),
    picture: oneOf(PICTURES, raw.picture, DEFAULT_LOOK.picture),
  };
}

/** Page styles for every look, written once from the list above. */
export const LOOK_CSS = LOOK_NAMES.filter((n) => n !== "loop")
  .map((n) => {
    const l = LOOKS[n];
    return `:root[data-look="${n}"]{--brand:${l.brand};--brand-grid:color-mix(in srgb,${l.brand} 78%,#000)}:root[data-look="${n}"]:not([data-theme="dark"]){--background:${l.canvas};--card:${l.card};--popover:${l.card};--chrome:color-mix(in srgb,${l.canvas} 80%,transparent)}:root[data-look="${n}"][data-theme="dark"]{--brand:${l.brandDark}}`;
  })
  .join("");

/** The full name when it is short, otherwise the first name: "Good morning, Asha R". */
export function greetingName(name: string): string {
  const n = name.trim();
  return n.length <= 16 ? n : n.split(/\s+/)[0]!;
}

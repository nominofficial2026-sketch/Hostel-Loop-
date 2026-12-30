import type { Look } from "@/lib/shared/look";

const KEY = "hl_look";

export const prefersDark = () => window.matchMedia("(prefers-color-scheme: dark)").matches;

/** Puts a look on the page and remembers it here, so the next page opens in it without a flash. */
export function applyLook(l: Look): void {
  const d = document.documentElement.dataset;
  const set = (key: string, value: string, on: boolean) => {
    if (on) d[key] = value;
    else delete d[key];
  };
  set("theme", "dark", l.mode === "dark" || (l.mode === "auto" && prefersDark()));
  set("look", l.look, l.look !== "loop");
  set("titles", l.titles, l.titles !== "tall");
  set("motion", l.motion, l.motion !== "full");
  try {
    localStorage.setItem(KEY, JSON.stringify(l));
  } catch {
    // storage unavailable: the look still applies to this page
  }
}

/** On sign-out: the next person on a shared tablet must not see someone else's look. */
export function forgetLook(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing stored
  }
}

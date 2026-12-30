import type { Lang } from "@/lib/shared/i18n";

const KEY = "hl_lang";

/** Language last chosen on this device (before anyone has signed in). */
export function savedLang(): Lang {
  try {
    const v = localStorage.getItem(KEY);
    return v === "kn" || v === "hi" ? v : "en";
  } catch {
    return "en"; // storage blocked
  }
}

export function rememberLang(l: Lang) {
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* storage blocked: the choice lasts for this page only */
  }
}

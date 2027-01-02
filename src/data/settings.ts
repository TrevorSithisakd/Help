import { phone } from "../desktop";
import { store } from "./store";
import type { Settings } from "./types";

const ME = "me";
const DEFAULTS: Settings = { id: ME, name: "", photo: null, theme: "system", textSize: "default", notify: true, summary: true, morning: 480, alerts: null, limit: 0, quiet: false, quietFrom: 1320, quietTo: 420, daily: true, evening: 1200, weekly: true, resetDay: 6, resetAt: 1020, anywhere: true, keys: "Ctrl+Alt+KeyA", startup: false, deleted: false };
/** The text styles are Apple's Mac sizes. At 131% they match its phone sizes. */
const SIZE = phone ? { default: "131.25%", large: "146%", larger: "160%" } : { default: "", large: "112.5%", larger: "125%" };

let last: { from?: Settings; to: Settings } = { to: DEFAULTS };
/** Settings that arrived in a later version are empty in an older planner, so they start at their defaults. */
export function settings(): Settings {
  const from = store.settings.get(ME);
  if (from !== last.from) last = { from, to: { ...DEFAULTS, ...Object.fromEntries(Object.entries(from ?? {}).filter(([, v]) => v !== null)) } as Settings };
  return last.to;
}
/** Settings show their effect at once and are easy to set back, so Ctrl+Z leaves them alone. */
export const setSettings = (set: Partial<Settings>) => store.save([...(store.settings.has(ME) ? [] : [{ tbl: "settings" as const, id: ME, set: DEFAULTS, byApp: true }]), { tbl: "settings", id: ME, set }], { undo: false });

const SIDE = 256;
/** Cuts the middle square out of a picture and shrinks it. Only the pixels are kept, so where a photo was taken is dropped. */
export async function setPhoto(file: Blob) {
  const img = await createImageBitmap(file);
  const c = Object.assign(document.createElement("canvas"), { width: SIDE, height: SIDE });
  const cut = Math.min(img.width, img.height);
  const pen = c.getContext("2d")!;
  pen.imageSmoothingQuality = "high";
  pen.drawImage(img, (img.width - cut) / 2, (img.height - cut) / 2, cut, cut, 0, 0, SIDE, SIDE);
  img.close();
  setSettings({ photo: c.toDataURL("image/webp", 0.88) });
}

/** Puts the chosen theme and text size on the page. */
export const showAppearance = () => showLook(settings());
export function showLook({ theme, textSize }: Pick<Settings, "theme" | "textSize">) {
  const root = document.documentElement;
  root.classList.toggle("phone", phone);
  if (theme === "system") delete root.dataset.theme;
  else root.dataset.theme = theme;
  if (root.dataset.size !== textSize) {
    root.dataset.size = textSize;
    root.style.fontSize = SIZE[textSize];
  }
}

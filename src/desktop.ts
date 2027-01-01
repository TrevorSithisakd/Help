import { invoke, isTauri } from "@tauri-apps/api/core";

/** Inside the installed app, rather than a browser used for development and the checks. */
export const native = isTauri();
export const phone = /Android/.test(navigator.userAgent);
export const desktop = native && !phone;

/** Links open in the person's own browser, never inside the app. */
export async function openLink(e: React.MouseEvent, url: string) {
  if (!native) return;
  e.preventDefault();
  (await import("@tauri-apps/plugin-opener")).openUrl(url);
}
export async function windowButton(action: "minimize" | "toggleMaximize" | "close") {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow()[action]();
}
/** Saves whatever is still being typed before the window goes away. With `hide`, it only hides. */
export async function beforeClose(save: () => Promise<void>, hide: () => (() => Promise<void>) | null) {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().onCloseRequested(async (e) => {
    const away = hide();
    if (away) e.preventDefault();
    await save();
    // If it can't hide, it closes after all.
    await away?.().catch(() => invoke("anywhere_quit"));
  });
}

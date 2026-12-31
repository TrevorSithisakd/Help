import { isTauri } from "@tauri-apps/api/core";

export const desktop = isTauri();

/** Links open in the person's own browser, never inside the app. */
export async function openLink(e: React.MouseEvent, url: string) {
  if (!desktop) return;
  e.preventDefault();
  (await import("@tauri-apps/plugin-opener")).openUrl(url);
}
export async function windowButton(action: "minimize" | "toggleMaximize" | "close") {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow()[action]();
}
/** Saves whatever is still being typed before the window goes away. */
export async function beforeClose(save: () => Promise<void>) {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().onCloseRequested(save);
}

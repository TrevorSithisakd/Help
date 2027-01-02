import { useSyncExternalStore } from "react";
import { NO_FILTER, type Filter } from "./planner/select";

/** From src-tauri/src/update.rs */
export type Update = { version: string; /** What is new */ notes: string[]; /** Windows: it needs no installer, so it can wait until the window closes */ swaps: boolean };

/** Short-lived screen state that isn't part of the saved data. */
type Ui = { filter: Filter; toast: { text: string; undo: boolean; id: number } | null; sidebar: boolean | null; adding: boolean; /** What the phone's Add sheet was opened with from outside. Shared words are kept as they are, and the app before comes back afterwards */ given: { title: string; url: string | null; asIs: boolean; outside: boolean } | null; /** A new shortcut is being pressed in Settings */ recording: boolean; /** Another program has the shortcut */ keysTaken: boolean; ask: Ask | null; /** Overdue tasks are being gone through */ settling: boolean; /** The open menu of a card, and where it opens */ menu: { id: string; on: string | null; x: number; y: number } | null; /** The new version that is waiting */ update: Update | null; /** The phone is downloading or installing an update */ updating: boolean; /** The paired phone or PC */ link: { state: "ok" | "away" | "old"; at: string | null } | null; /** Sync through the server. Missing when this copy of the app has no server */ relay: { state: "off" | "ok" | "away" | "old"; at: string | null; code: string | null; /** Whether reminders also go to a Discord channel. "gone" when its webhook was deleted */ discord: "ok" | "gone" | null } | null; /** The code the phone is showing */ offer: { code: string; address: string | null } | null };
export type Ask = { title: string; text: string; /** Points shown above the text */ list?: string[]; choices: { label: string; danger?: boolean; pick: () => void }[] };
let ui: Ui = { filter: NO_FILTER, toast: null, sidebar: null, adding: false, given: null, recording: false, keysTaken: false, ask: null, settling: false, menu: null, update: null, updating: false, link: null, relay: null, offer: null };
const listeners = new Set<() => void>();
export const setUi = (p: Partial<Ui>) => {
  ui = { ...ui, ...p };
  listeners.forEach((l) => l());
};
export const getUi = () => ui;
export const useUi = () => useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => ui);

let n = 0;
export function toast(text: string, undo = false) {
  const id = ++n;
  setUi({ toast: { text, undo, id } });
  setTimeout(() => ui.toast?.id === id && setUi({ toast: null }), 7000);
}

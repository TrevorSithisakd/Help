import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { addQuick, liveGoals } from "./data/actions";
import { settings } from "./data/settings";
import { store } from "./data/store";
import type { TextSize, Theme } from "./data/types";
import { today } from "./planner/dates";
import { parseQuick } from "./planner/quickadd";
import { readShared } from "./planner/shared";
import { go } from "./router";
import { getUi, setUi, toast } from "./ui";
import { takeOver } from "./update";

/** What the small box needs to know. It has no planner of its own: only the main window writes, so two never write over each other. */
export type Look = { goals: { id: string; name: string }[]; theme: Theme; textSize: TextSize };
export type Saved = { id: string; /** Where it went, or null when it couldn't be saved */ said: string | null };

/** The window of this page. The small box is a window of its own, with the same page in it. */
export const isBox = () => (window as { __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } } }).__TAURI_INTERNALS__?.metadata?.currentWindow?.label === "add";

let ready = false;
/** Whether closing the window should only hide it. */
export const stays = () => ready && settings().anywhere;

/** Windows: the shortcut, the box it opens, and the icon near the clock (src-tauri/src/anywhere.rs). */
export async function startAnywhere(finish: () => Promise<void>) {
  const look = () => void emit("add-look", { goals: liveGoals().filter((g) => g.status !== "done").map(({ id, name }) => ({ id, name })), theme: settings().theme, textSize: settings().textSize } satisfies Look);
  await listen("add-hello", look);
  await listen<{ id: string; text: string }>("add-save", async ({ payload: { id, text } }) => {
    // Asked twice when the first answer was slow.
    const said = store.items.has(id) ? "Added" : addQuick(parseQuick(text, liveGoals()), { id }).said;
    await store.flush();
    void emit("add-saved", { id, said: store.failed ? null : said } satisfies Saved);
  });
  await listen("quit", async () => {
    await finish();
    void invoke("anywhere_quit");
  });
  let was = "", last = Promise.resolve();
  const apply = () => {
    const { anywhere: on, keys, startup } = settings(), args = { on, keys: getUi().recording ? "" : keys, startup }, now = JSON.stringify(args);
    if (now === was) return;
    was = now;
    last = last.then(async () => {
      try {
        const free = await invoke<boolean>("anywhere_set", args);
        ready = true;
        setUi({ keysTaken: !free });
      } catch (e) {
        console.error(e);
        ready = false;
        await invoke("remind_show");
      }
    });
  };
  store.subscribe(apply);
  addEventListener("keys-recording", apply);
  apply();
}

/** In place of closing. The next time the window shows, it is as if it had just been opened. */
export async function tuck() {
  const tell = !(await store.note("tucked"));
  await invoke("anywhere_tuck", { tell });
  if (tell) await store.setNote("tucked", "yes");
  setUi({ ask: null, menu: null, settling: false, adding: false });
  go({ page: "week", date: today() });
  await takeOver();
}

type Bridge = { shared(): string; leave(said: string): void; canTile(): boolean; hasTile(): boolean; addTile(): void };
const bridge = () => (window as never as { Phone?: Bridge }).Phone;
export const canTile = () => bridge()?.canTile?.() ?? false;
/** Whether the button is in Quick Settings, as far as Android has said. */
export const hasTile = () => bridge()?.hasTile?.() ?? false;
export const addTile = () => bridge()!.addTile();

/** A link, button or share from outside the app. */
export function addFromOutside(phone: boolean) {
  if (!phone) return go({ page: "week", date: today() }), setUi({ sidebar: true, adding: true });
  const { subject, text, outside } = JSON.parse(bridge()?.shared?.() || "{}") as { subject?: string; text?: string; outside?: boolean };
  const given = subject || text ? readShared(subject ?? "", text ?? "") : null;
  setUi({ ask: null, menu: null, settling: false, adding: true, given: { title: given?.title ?? "", url: given?.url ?? null, asIs: !!given, outside: !!outside } });
}
/** Closes the phone's Add sheet. When another app was on the screen before, it comes back. */
export async function doneAdding(said: string | null) {
  const back = getUi().given?.outside;
  setUi({ adding: false, given: null });
  if (!back) return void (said && toast(said, true));
  await store.flush();
  if (store.failed) return;
  bridge()!.leave(said ?? "");
}

/**
 * What the phone does now and then while Help is closed: gets what changed on other devices, sends what didn't get out, and works out the
 * notifications again. scripts/Background.kt opens this without a screen. It is the same code as the app, so both always agree.
 */
import { addDueRepeats } from "./data/actions";
import { desktopDriver } from "./data/desktop";
import { setStore, Store, store } from "./data/store";
import { syncOnce } from "./relay";
import { listFor, takeAnswers } from "./remind";

type Native = { answers(): string; answered(n: number): void; snoozed(): string; call(id: number, command: string, args: string): void; done(reminders: string): void };
const w = window as never as { Native: Native; answer(id: number, ok: boolean, body: string): void; __TAURI_INTERNALS__: unknown };
const waiting = new Map<number, { ok(v: unknown): void; no(e: string): void }>();
let n = 0;
w.answer = (id, ok, body) => {
  const p = waiting.get(id);
  waiting.delete(id);
  if (ok) p?.ok(JSON.parse(body));
  else p?.no(body);
};
// The app's own calls to the Rust side go through here instead.
w.__TAURI_INTERNALS__ = {
  invoke: (command: string, args: unknown) => new Promise((ok, no) => {
    waiting.set(++n, { ok, no });
    w.Native.call(n, command, JSON.stringify(args ?? {}));
  }),
};

void (async () => {
  let list = "";
  try {
    setStore(new Store(await desktopDriver()));
    await store.load();
    // What was pressed on a notification goes first, so that other devices hear of it in the same round.
    await takeAnswers({ read: () => w.Native.answers(), taken: (n) => w.Native.answered(n) });
    await syncOnce();
    addDueRepeats();
    await store.flush();
    // With a change that couldn't be saved, the old list is the safer one.
    if (!store.failed) list = JSON.stringify(await listFor({ snoozed: () => w.Native.snoozed() }));
  } catch (e) {
    console.warn(String(e));
  }
  w.Native.done(list);
})();

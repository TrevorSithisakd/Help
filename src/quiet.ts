import { invoke } from "@tauri-apps/api/core";
import { addDueRepeats } from "./data/actions";
import { desktopDriver } from "./data/desktop";
import { setStore, Store, store } from "./data/store";
import { syncOnce } from "./relay";
import { answer, deviceOut, listFor } from "./remind";

/**
 * On Windows, pressing Done or Snooze while Help is closed starts it without a window (src-tauri/src/remind.rs). This does what was asked,
 * tells the other devices, hands Windows the new list and closes. True when it took this road and the app should go no further.
 */
export async function quietly() {
  if (!(await invoke<boolean>("remind_quiet"))) return false;
  let ok = false;
  try {
    setStore(new Store(await desktopDriver()));
    await store.load();
    addDueRepeats();
    const out = deviceOut(), tell = async () => out.set(await listFor(out));
    do {
      for (const hash of await invoke<string[]>("remind_opened")) await answer(hash);
      await store.flush();
      await tell();
      await Promise.race([syncOnce(), new Promise((r) => setTimeout(r, 15_000))]);
      addDueRepeats();
      await store.flush();
      await tell();
      ok = !store.failed;
      // Another button may have been pressed meanwhile. If the person opened Help meanwhile, the window is there, and the app starts as usual.
    } while (!(await invoke<boolean>("remind_close", { ok })));
  } catch (e) {
    console.error(e);
    await invoke("remind_close", { ok: false });
  }
  location.reload();
  return true;
}

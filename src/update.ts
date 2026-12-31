import { invoke } from "@tauri-apps/api/core";
import { store } from "./data/store";
import { phone } from "./desktop";
import { getUi, setUi, toast } from "./ui";

const MINUTE = 60_000;

/** Looks for a new version now, every 15 minutes, and when the person comes back to the app. Being offline is fine: it tries again later. */
export function watchForUpdates(find = () => invoke<string | null>("update_find")) {
  let last = 0, busy = false;
  const look = async () => {
    if (busy) return;
    busy = true;
    last = Date.now();
    // A failed look keeps an update that was already offered.
    await find().then((update) => setUi({ update }), () => {});
    busy = false;
  };
  void look();
  setInterval(look, 15 * MINUTE);
  addEventListener("focus", () => void (Date.now() - last > 2 * MINUTE && look()));
}

export function askToUpdate() {
  setUi({
    ask: {
      title: `Update to version ${getUi().update}?`,
      text: phone ? "Your phone downloads the new version. Open it when it finishes, and Android asks before installing. Your planner stays as it is." : "Help closes, updates and opens again. It takes a few seconds, and your planner stays as it is.",
      choices: [{ label: phone ? "Download" : "Update and Restart", pick: () => (setUi({ ask: null }), void install()) }],
    },
  });
}

async function install() {
  store.settle();
  await store.flush();
  if (store.failed) return toast("Couldn’t save your last change, so the update is waiting. Try again in a moment.");
  await invoke("update_install").catch(() => toast("Couldn’t install the update. Try again later."));
}

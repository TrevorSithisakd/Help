import { invoke } from "@tauri-apps/api/core";
import { store } from "./data/store";
import { getUi, setUi, toast } from "./ui";

/** Looks for a new version now and every few hours. Being offline is fine: it tries again later. */
export function watchForUpdates() {
  const look = () => invoke<string | null>("update_find").then((update) => setUi({ update }), () => {});
  void look();
  setInterval(look, 4 * 3_600_000);
}

export function askToUpdate() {
  setUi({
    ask: {
      title: `Update to version ${getUi().update}?`,
      text: "Help closes, updates and opens again. It takes a few seconds, and your planner stays as it is.",
      choices: [{ label: "Update and Restart", pick: () => (setUi({ ask: null }), void install()) }],
    },
  });
}

async function install() {
  store.settle();
  await store.flush();
  if (store.failed) return toast("Couldn’t save your last change, so the update is waiting. Try again in a moment.");
  await invoke("update_install").catch(() => toast("Couldn’t install the update. Try again later."));
}

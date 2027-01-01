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
      text: phone ? "Help downloads the new version, about 30 MB, and installs it. It closes to finish, and a notification opens it again. Your planner stays as it is." : "Help closes, updates and opens again. It takes a few seconds, and your planner stays as it is.",
      choices: [{ label: phone ? "Update" : "Update and Restart", pick: () => (setUi({ ask: null }), void install()) }],
    },
  });
}

async function install() {
  store.settle();
  await store.flush();
  if (store.failed) return toast("Couldn’t save your last change, so the update is waiting. Try again in a moment.");
  if (phone) setUi({ updating: true });
  try {
    const file = await invoke<string | null>("update_install");
    if (file) (window as never as { Phone: { install(path: string): void } }).Phone.install(file);
  } catch {
    stopped("Couldn’t get the update. Check your connection and try again.");
  }
}

function stopped(why: string) {
  setUi({ updating: false });
  toast(why);
}
// What Android said, from scripts/Updater.kt. When it works, Android closes the app, so nothing comes back.
addEventListener("phone-update-stopped", () => stopped("The update wasn’t installed. You can try again any time."));
addEventListener("phone-update-failed", () => stopped("Android couldn’t install the update. Try again later."));

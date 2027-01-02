import { invoke } from "@tauri-apps/api/core";
import { store } from "./data/store";
import { phone } from "./desktop";
import { getUi, setUi, toast, type Update } from "./ui";

const MINUTE = 60_000;

/** Looks for a new version now, every 15 minutes, and when the person comes back to the app. Being offline is fine: it tries again later. */
export function watchForUpdates(find = () => invoke<Update | null>("update_find")) {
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
  const { version, notes, swaps } = getUi().update!;
  const pick = (later: boolean) => () => (setUi({ ask: null }), void install(later));
  setUi({
    ask: {
      title: `Update to version ${version}`,
      list: notes,
      text: phone ? "Help downloads the new version, about 30 MB, and installs it. It closes to finish, and a notification opens it again. Your planner stays as it is."
        : swaps ? "Restarting takes a few seconds and comes back to this page. Or keep going, and the new version takes over once you close Help."
        : "Help closes, updates and opens again. It takes a few seconds, and your planner stays as it is.",
      choices: phone ? [{ label: "Update", pick: pick(false) }] : swaps ? [{ label: "Restart Now", pick: pick(false) }, { label: "When I Close It", pick: pick(true) }] : [{ label: "Update and Restart", pick: pick(false) }],
    },
  });
}

/** The new version has the app's place already, and this one still runs. */
let waiting = false;
/** Once the window is closed, nobody is looking, so the new version can take over. */
export const takeOver = async () => void (waiting && (await invoke("update_switch")));

async function install(later: boolean) {
  const { version } = getUi().update!;
  store.settle();
  await store.flush();
  if (store.failed) return toast("Couldn’t save your last change, so the update is waiting. Try again in a moment.");
  if (phone) setUi({ updating: true });
  try {
    const file = await invoke<string | null>("update_install", { later, page: `help-planner:${location.hash.replace(/^#\//, "")}` });
    if (file) (window as never as { Phone: { install(path: string): void } }).Phone.install(file);
    if (!later) return;
    waiting = true;
    setUi({ update: null });
    toast(`Version ${version} takes over when you close Help`);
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

import "@fontsource-variable/inter";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { invoke } from "@tauri-apps/api/core";
import { isBox, startAnywhere, stays, tuck } from "./anywhere";
import { AddBox } from "./components/AddBox";
import { isLocked, Locked } from "./Locked";
import { addDueRepeats } from "./data/actions";
import { showAppearance } from "./data/settings";
import { setStore, Store, store } from "./data/store";
import { beforeClose, desktop, native } from "./desktop";
import { startLink } from "./link";
import { startBackups } from "./backup";
import { startRelay } from "./relay";
import { deviceOut, startReminders } from "./remind";
import { quietly } from "./quiet";
import { startSettling } from "./settle";
import { watchForUpdates } from "./update";
import "./design/tokens.css";
import "./design/styles.css";

const root = createRoot(document.getElementById("root")!);
const openApp = async () => {
  // A button on a notification started the app. It does that without a window, and closes again.
  if (desktop && (await quietly())) throw new Error("This window should have closed.");
  const driver = native ? await (await import("./data/desktop")).desktopDriver() : await (await import("./data/browser")).browserDriver();
  setStore(new Store(driver));
  await store.load();
  showAppearance();
  store.subscribe(showAppearance);
  // Repeating tasks arrive with their day: now, at midnight, and when the PC wakes up.
  addDueRepeats();
  setInterval(() => addDueRepeats(), 30_000);
  addEventListener("focus", () => addDueRepeats());
  const finish = () => {
    store.settle();
    return store.flush();
  };
  addEventListener("pagehide", () => void finish());
  addEventListener("visibilitychange", () => document.hidden && void finish());
  if (desktop) await beforeClose(finish, () => (stays() ? tuck : null));
  if (native) {
    watchForUpdates();
    void startLink();
    void startRelay();
    startBackups();
    startSettling();
  }
  // The automated checks fill the database through the same store the app uses. Left out of normal builds.
  if (import.meta.env.VITE_CHECKS) (window as never as Record<string, unknown>).help = await import("./checks");
  root.render(<App />);
  // Last, so that trouble with notifications never keeps the planner from opening.
  if (native) startReminders(deviceOut()).catch(console.error);
  if (desktop) startAnywhere(finish).catch(console.error);
};
if (isBox()) root.render(<AddBox />);
else openApp().catch((e) => {
  // Windows may have started Help without its window.
  if (desktop) invoke("remind_show").catch(() => {});
  if (isLocked(e)) root.render(<Locked why={String(e)} />);
  else root.render(<div role="alert" style={{ padding: "2rem" }}><h1 className="t-title2">Help couldn’t open your planner</h1><p>Your data hasn’t been changed. Close the app and open it again. If this keeps happening, send this message to whoever looks after the app:</p><p>{String(e)}</p></div>);
});

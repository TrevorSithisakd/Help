import { useEffect, useState } from "react";
import { addTile, canTile, hasTile } from "../anywhere";
import { settings, setSettings } from "../data/settings";
import { desktop } from "../desktop";
import { keyNames, pressedKeys } from "../planner/keys";
import { setUi, toast, useUi } from "../ui";
import { Icon } from "./bits";
import { OnOff } from "./NotifySection";

/** Shows the shortcut, and after a press waits for a new one. The old one is off meanwhile, so that it can be pressed again. */
function Keys() {
  const { keys } = settings();
  const { recording, keysTaken } = useUi();
  const [bad, setBad] = useState(false);
  const record = (on: boolean) => {
    setBad(false);
    setUi({ recording: on });
    dispatchEvent(new Event("keys-recording"));
  };
  useEffect(() => {
    if (!recording) return;
    const key = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return record(false);
      const k = pressedKeys(e);
      if (k === null) return setBad(true);
      if (!k) return;
      setSettings({ keys: k });
      record(false);
    };
    const stop = () => record(false);
    addEventListener("keydown", key, true);
    addEventListener("blur", stop);
    return () => (removeEventListener("keydown", key, true), removeEventListener("blur", stop));
  }, [recording]);
  useEffect(() => () => record(false), []);
  return (
    <div className="set-row">
      <div className="about"><b>Shortcut</b><span className={`t-callout ${!recording && keysTaken ? "late-head" : "dim"}`} role="status">
        {recording ? (bad ? "Use at least two of Ctrl, Alt, Shift and Win, plus one more key." : "Press the new keys now, or Esc to keep the old ones.") : keysTaken ? "Another program already uses these keys, so choose others." : "Works in any program, also when Help’s window is closed."}</span></div>
      <button type="button" className={`btn${recording ? " main" : ""}`} aria-label={recording ? "Waiting for the new shortcut" : `Change shortcut, now ${keyNames(keys)}`} onClick={() => record(!recording)}>{recording ? "Press Keys…" : keyNames(keys)}</button>
    </div>
  );
}

/** The phone's button. Android adds it in the background, so this listens for how it went. */
function Tile() {
  const [there, setThere] = useState(hasTile);
  useEffect(() => {
    const look = () => setThere(hasTile());
    const failed = () => toast("Android couldn’t add the button. Try again in a moment.");
    addEventListener("phone-tile", look);
    const already = () => toast("Android says the button is already there. Look for Add a Task on the last page of Quick Settings.");
    addEventListener("phone-tile-failed", failed);
    addEventListener("phone-tile-already", already);
    return () => (removeEventListener("phone-tile", look), removeEventListener("phone-tile-failed", failed), removeEventListener("phone-tile-already", already));
  }, []);
  return (
    <div className="set-row">
      <div className="about"><b>Button in Quick Settings</b><span className="t-callout dim" role="status">{there
        ? "It’s called Add a Task, and Android puts it after your other buttons. Swipe down twice from the top of the screen, then left to the last page. Press the pencil there to drag it to the front."
        : "Add a task from any app by swiping down. Sharing text or a link to Help works too."}</span></div>
      <div className="row">
        {there && <span className="row"><Icon n="check" size={15} />Added</span>}
        <button type="button" className="btn" onClick={addTile}>{there ? "Add It Again" : "Add the Button"}</button>
      </div>
    </div>
  );
}

export function AnywhereSection() {
  const s = settings();
  if (!desktop && !canTile()) return null;
  return (
    <section aria-label="Add from anywhere">
      <div className="sect-head"><h2 className="t-title3">Add from Anywhere</h2></div>
      {desktop ? <>
        <div className="set-row">
          <div className="about"><b>Add a task from any program</b><span className="t-callout dim">{s.anywhere ? "Closing the window keeps Help running near the clock. To stop it, right-click its icon there and choose Quit Help." : "Closing the window quits Help."}</span></div>
          <OnOff label="Add a task from any program" on={s.anywhere} set={(anywhere) => setSettings({ anywhere })} />
        </div>
        {s.anywhere && <>
          <Keys />
          <div className="set-row">
            <div className="about"><b>Start with Windows</b><span className="t-callout dim">Help waits near the clock without opening its window.</span></div>
            <OnOff label="Start with Windows" on={s.startup} set={(startup) => setSettings({ startup })} />
          </div>
        </>}
      </> : <Tile />}
    </section>
  );
}

import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { phone } from "./desktop";

/** How src-tauri/src/db.rs says that the planner is there but this device can't unlock it. */
export const isLocked = (e: unknown) => String(e).startsWith("planner-locked");

/** In place of the app, so nothing here may use the planner. */
export function Locked({ why }: { why: string }) {
  const [sure, setSure] = useState(false);
  const [bad, setBad] = useState("");
  const startAgain = async () => {
    try {
      await invoke("db_set_aside");
      if (phone) (window as never as { Phone: { newKey(): void } }).Phone.newKey();
      await invoke("db_restart");
      location.reload();
    } catch (e) {
      setBad(String(e));
    }
  };
  return (
    <main className="locked">
      <h1 className="t-title2">Help can’t unlock your planner</h1>
      <p>Your planner is still here and hasn’t been changed, but {phone ? "this phone" : "Windows"} didn’t give Help the key to it. {phone ? "Restart the phone" : "Restart the PC"}, then open Help again.</p>
      {!phone && <p>This can happen after someone else resets your Windows password, or after the files were copied from another PC.</p>}
      <h2 className="t-title3">If that doesn’t help</h2>
      <p>Start with an empty planner, then get your tasks and goals back in Settings. Use your recovery code under Sync, or open a backup you saved somewhere else under Backup. Help keeps the locked planner in a folder of its own.</p>
      {sure
        ? <div className="row"><button type="button" className="btn danger" autoFocus onClick={() => void startAgain()}>Start an Empty Planner</button><button type="button" className="btn" onClick={() => setSure(false)}>Cancel</button></div>
        : <button type="button" className="btn" onClick={() => setSure(true)}>Start Again</button>}
      {bad && <p role="alert">That didn’t work, and nothing was deleted: {bad}</p>}
      <p className="t-callout dim">{why}</p>
    </main>
  );
}

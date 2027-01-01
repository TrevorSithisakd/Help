import { useEffect, useRef, useState } from "react";
import { backups, canBackUp, chooseFolder, countOf, exportText, folder, forgetFolder, keepNow, openBackup, readBackup, restore, saveCopy, type Kept } from "../backup";
import { phone } from "../desktop";
import { longDate, relativeDay, time } from "../planner/dates";
import { setUi, toast } from "../ui";

const when = (k: Kept) => `${relativeDay(k.day)}${k.mins === null ? "" : `, ${time(k.mins)}`}`;

function askToRestore(read: () => Promise<ReturnType<typeof readBackup>>, from: string) {
  read().then((b) => {
    const { items, goals } = countOf(b);
    setUi({
      ask: {
        title: `Restore the backup from ${from}?`, text: `It has ${items} ${items === 1 ? "task or event" : "tasks and events"} and ${goals} ${goals === 1 ? "goal" : "goals"}. Anything added or changed since then goes back to how it was, on your synced devices too. Help backs up what you have now first.`,
        choices: [{
          label: "Restore", danger: true, pick: () => {
            setUi({ ask: null });
            restore(b).then(() => toast("Your planner is restored", true), () => toast("Couldn’t save a backup of what you have now, so nothing was changed. Try again in a moment."));
          },
        }],
      },
    });
  }, (e) => toast(e instanceof Error && e.message === "newer" ? "That backup was made by a newer version. Update Help, then try again." : "That file isn’t a Help backup, or it’s damaged. Nothing was changed."));
}

export function BackupSection() {
  const [list, setList] = useState<Kept[]>([]);
  const [place, setPlace] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!canBackUp()) return;
    const look = () => void Promise.all([backups().then(setList), folder().then(setPlace)]).catch(() => {});
    look();
    addEventListener("backed-up", look);
    return () => removeEventListener("backed-up", look);
  }, []);
  if (!canBackUp()) return null;
  const last = list.find((k) => !k.before);
  const save = (what: () => Promise<boolean>, done: string) => what().then((ok) => ok && toast(done), () => toast("Couldn’t save the file there. Try another place."));
  return (
    <section aria-label="Backup">
      <div className="sect-head"><h2 className="t-title3">Backup</h2></div>
      <div className="set-row">
        <div className="about"><b>Automatic backups</b><span className="t-callout dim" role="status">{last ? `Last one: ${when(last)}. ` : ""}Help keeps one a day for a week, then one a week for a month.</span></div>
        <button type="button" className="btn" onClick={() => void keepNow().then(() => toast("Backed up"), () => toast("Couldn’t save a backup. Check that this device has free space."))}>Back Up Now</button>
      </div>
      {phone ? (
        <div className="set-row">
          <div className="about"><b>Keep a copy elsewhere</b><span className="t-callout dim">Automatic backups go if you remove Help or lose your phone. Save a copy in a place like Google Drive. Anyone who can open that file can read it.</span></div>
          <button type="button" className="btn" onClick={() => save(saveCopy, "Copy saved")}>Save a Copy</button>
        </div>
      ) : (
        <div className="set-row">
          <div className="about"><b>Second folder</b><span className="t-callout dim path">{place ? `Each backup also goes to ${place}. Anyone who can open that folder can read it.` : "Also keep each backup in a folder you choose, such as one in OneDrive or on another drive."}</span></div>
          <div className="row">
            {place && <button type="button" className="btn" onClick={() => void forgetFolder().then(() => setPlace(null))}>Stop</button>}
            <button type="button" className="btn" onClick={() => void chooseFolder().catch(() => toast("Couldn’t save to that folder. Choose another one."))}>{place ? "Change Folder" : "Choose Folder"}</button>
          </div>
        </div>
      )}
      <div className="set-row">
        <div className="about"><b>Restore</b><span className="t-callout dim">Puts your planner back to how it was in a backup.</span></div>
        <div className="row">
          <input ref={file} type="file" accept=".json,application/json,application/octet-stream" hidden aria-label="Backup file" onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) askToRestore(async () => readBackup(await f.text()), f.name);
          }} />
          <button type="button" className="btn" onClick={() => file.current!.click()}>Open a File</button>
          <button type="button" className="btn" aria-expanded={open} disabled={!list.length} onClick={() => setOpen(!open)}>{open ? "Hide Backups" : "Show Backups"}</button>
        </div>
      </div>
      {open && (
        <ul className="backups" aria-label="Backups">
          {list.map((k) => (
            <li key={k.name}>
              <span>{when(k)}{k.before && <span className="dim"> Before a restore</span>}</span>
              <button type="button" className="btn" aria-label={`Restore ${when(k)}`} onClick={() => askToRestore(() => openBackup(k.name), k.mins === null ? longDate(k.day) : `${longDate(k.day)}, ${time(k.mins)}`)}>Restore</button>
            </li>
          ))}
        </ul>
      )}
      <div className="set-row">
        <div className="about"><b>Export</b><span className="t-callout dim">Everything as a plain file to read in any notes app. Help can’t restore from it.</span></div>
        <button type="button" className="btn" onClick={() => save(exportText, "Exported")}>Export</button>
      </div>
    </section>
  );
}

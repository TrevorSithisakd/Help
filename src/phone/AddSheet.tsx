import { useEffect, useId, useState } from "react";
import { Choice, goalName, Icon } from "../components/bits";
import { DateField, EndField, LengthField, TimeField } from "../components/pickers";
import { addItem, liveGoals, wentTo } from "../data/actions";
import { IMPORTANCE } from "../planner/alerts";
import type { Freq, Importance, Item } from "../data/types";
import { today } from "../planner/dates";
import { parseQuick } from "../planner/quickadd";
import { useUi } from "../ui";
import { doneAdding } from "../anywhere";
import { newId } from "../data/store";
import { siteName } from "../planner/links";

const close = () => void doneAdding(null);
type Set = Partial<Pick<Item, "date" | "start" | "mins" | "goal" | "repeat" | "importance">>;
const REPEATS: [string, string][] = [["", "Never"], ["day1", "Every day"], ["week1", "Every week"], ["week2", "Every 2 weeks"], ["month1", "Every month"], ["year1", "Every year"]];

/** Adding on the phone. Words such as "tomorrow 6pm" fill in the fields below, and a field set by hand wins over the words. */
export function AddSheet({ day }: { day: string }) {
  const ids = { date: useId(), time: useId(), end: useId(), mins: useId() };
  const [kind, setKind] = useState<Item["kind"]>("task");
  const { given } = useUi();
  const [text, setText] = useState(given?.title ?? "");
  const [set, setSet] = useState<Set>({});
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);
  // Words from another app are a title as they stand, such as the name of a page with a date in it.
  const q = given?.asIs ? { title: text.trim(), date: null, start: null, mins: null, goal: null, repeat: null } : parseQuick(text, liveGoals());
  const put = (p: Set) => setSet({ ...set, ...p });
  const start = set.start !== undefined ? set.start : q.start;
  const date = set.date !== undefined ? set.date : (q.date ?? (kind === "event" ? day : start !== null ? today() : null));
  const mins = set.mins ?? q.mins ?? (kind === "event" ? 60 : 30);
  const goal = set.goal !== undefined ? set.goal : q.goal;
  const repeat = set.repeat !== undefined ? set.repeat : q.repeat;
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!q.title) return;
    const i = addItem({ title: q.title, kind, date: date ?? (repeat ? today() : null), start, mins, goal, repeat, importance: set.importance ?? "normal", links: given?.url ? [{ id: newId(), url: given.url, title: siteName(given.url) }] : [] });
    void doneAdding(wentTo(i));
  };
  return (
    <div className="scrim sheet-scrim" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="sheet glass" role="dialog" aria-modal="true" aria-label="Add"><form onSubmit={add}>
        <div className="row">
          <button type="button" className="round" aria-label="Cancel" onClick={close}><Icon n="x" size={18} /></button>
          <div className="segment grow" role="group" aria-label="Kind">{(["task", "event"] as const).map((k) => <button key={k} type="button" className="grow" aria-pressed={kind === k} onClick={() => setKind(k)}>{k === "task" ? "Task" : "Event"}</button>)}</div>
          <button className="btn main" disabled={!q.title}>Add</button>
        </div>
        <input className="sheet-title t-title2" type="text" autoFocus aria-label={kind === "event" ? "Add an event" : "Add a task"} placeholder={kind === "event" ? "Try “lunch Friday noon”" : "Try “gym tomorrow 6pm”"} value={text} onChange={(e) => setText(e.target.value)} enterKeyHint="done" />
        {given?.url && <p className="t-callout dim row"><Icon n="link" size={14} /><span>Keeps the link to {siteName(given.url)}</span></p>}
        <div className="fields">
          <div><label htmlFor={ids.date}>Date</label><DateField id={ids.date} value={date ?? ""} onChange={(d) => put({ date: d || null })} />{date && kind === "task" && <button type="button" className="icon-btn" aria-label="Clear date" onClick={() => put({ date: null, start: null })}><Icon n="x" size={13} /></button>}</div>
          <div><label htmlFor={ids.time}>Time</label><TimeField id={ids.time} value={start} onChange={(m) => put({ start: m })} />{start !== null && <button type="button" className="icon-btn" aria-label="Clear time" onClick={() => put({ start: null })}><Icon n="x" size={13} /></button>}</div>
          <div><label htmlFor={ids.mins}>Length</label><LengthField id={ids.mins} value={mins} onChange={(m) => put({ mins: m })} /></div>
          <div><label htmlFor={ids.end}>End time</label><EndField id={ids.end} start={start} mins={mins} onChange={put} /></div>
          <Choice label="Goal" value={goal ?? ""} onChange={(v) => put({ goal: v || null })} options={[["", "No goal"], ...liveGoals().filter((g) => g.status !== "done" || g.id === goal).map((g): [string, string] => [g.id, goalName(g.id)])]} />
          <Choice label="Importance" value={set.importance ?? "normal"} onChange={(v) => put({ importance: v as Importance })} options={IMPORTANCE} />
          <Choice label="Repeat" value={repeat ? `${repeat.freq}${repeat.every}` : ""} onChange={(v) => { const m = v.match(/^([a-z]+)(\d)$/); put({ repeat: m ? { freq: m[1] as Freq, every: Number(m[2]) } : null }); }} options={!repeat || REPEATS.some(([v]) => v === `${repeat.freq}${repeat.every}`) ? REPEATS : [...REPEATS, [`${repeat.freq}${repeat.every}`, `Every ${repeat.every} ${repeat.freq}s`]]} />
        </div>
      </form></div>
    </div>
  );
}

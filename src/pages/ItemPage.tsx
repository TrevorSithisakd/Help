import { useId, useRef, useState } from "react";
import { addPart, cardEdits, counted, deleteItem, edit, goalWeek, liveGoals, partLengths, repeatTask, scoped, splitTask, toggleDone, type Scope } from "../data/actions";
import { newId, store, useStore } from "../data/store";
import type { Energy, Freq, Importance, Item } from "../data/types";
import { addDays, daysBetween, duration, shortDate, today, weekOf } from "../planner/dates";
import { safeUrl, siteName } from "../planner/links";
import { bodyOf, NO_GOAL, partsOf } from "../planner/select";
import { href, swap } from "../router";
import { Bar, Choice, DraftArea, DraftInput, goalClass, goalName, Icon, Pop, titleOf } from "../components/bits";
import { AlertsField } from "../components/AlertsField";
import { IMPORTANCE, usualFor } from "../planner/alerts";
import { settings } from "../data/settings";
import { DateField, EndField, LengthField, TimeField } from "../components/pickers";
import { Notes } from "../components/Notes";
import { openLink, phone } from "../desktop";

const REPEATS: [string, string][] = [["", "Never"], ["day1", "Every day"], ["week1", "Every week"], ["week2", "Every 2 weeks"], ["month1", "Every month"], ["year1", "Every year"]];

function GoalBox({ i, save }: { i: Item; save: (p: Partial<Item>) => void }) {
  const [open, setOpen] = useState(false);
  const goal = i.goal ? store.goals.get(i.goal) : null;
  const w = goal ? goalWeek(goal.id) : null;
  const wk = weekOf(today());
  const now = goal?.milestones.find((m) => m.week === wk && !m.done) ?? goal?.milestones.find((m) => m.week === wk);
  const pick = (g: string | null) => (save({ goal: g }), setOpen(false));
  return (
    <section className={`goal-box ${goalClass(i.goal)}`} aria-label="Goal">
      <div className="row">
        <div className="grow">
          <span className="t-callout" style={{ display: "block" }}>Goal</span>
          {goal ? <a className="open t-title2" href={href({ page: "goal", id: goal.id })}>{goalName(goal.id)}<Icon n="right" /></a> : <span className="t-title2">No goal</span>}
        </div>
        <div className="anchor">
          <button type="button" className="btn" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>{goal ? "Change Goal" : "Choose Goal"}</button>
          {open && (
            <Pop close={() => setOpen(false)} label="Choose a goal">
              {[...liveGoals().map((g) => [g.id, goalName(g.id)] as const), [NO_GOAL, "No goal"] as const].map(([id, name]) => {
                const g = id === NO_GOAL ? null : id;
                return <button key={id} type="button" className={`menu-item ${goalClass(g)}`} aria-pressed={i.goal === g} onClick={() => pick(g)}><span className="dot" /><span className="grow">{name}</span>{i.goal === g && <Icon n="check" size={14} />}</button>;
              })}
            </Pop>
          )}
        </div>
      </div>
      {goal && w && (
        <div className="two" style={{ marginTop: "0.75rem", gap: "0.75rem 2rem" }}>
          <div><div className="t-callout">This week’s milestone</div><strong>{now ? now.title || "Untitled milestone" : "None set"}</strong></div>
          <div><div className="t-callout row"><span className="grow">Tasks this week</span><span>{w.total ? `${w.done} of ${w.total} done` : "No tasks"}</span></div><div style={{ marginTop: "0.5rem" }}><Bar {...w} /></div></div>
        </div>
      )}
    </section>
  );
}

function Subtasks({ i, save }: { i: Item; save: (p: Partial<Item>) => void }) {
  const [focus, setFocus] = useState<string | null>(null);
  const list = i.subtasks;
  const set = (id: string, p: object) => save({ subtasks: (store.items.get(i.id) ?? i).subtasks.map((s) => (s.id === id ? { ...s, ...p } : s)) });
  const add = () => {
    const id = newId();
    save({ subtasks: [...(store.items.get(i.id) ?? i).subtasks, { id, title: "", done: false }] });
    setFocus(id);
  };
  return (
    <section aria-label="Subtasks">
      <div className="sect-head"><h2 className="t-title3">Subtasks</h2>{list.length > 0 && <span className="t-callout dim">{list.filter((s) => s.done).length} of {list.length}</span>}</div>
      <ul>
        {list.map((s) => (
          <li key={s.id} className={`line ${goalClass(i.goal)}${s.done ? " is-done" : ""}`}>
            <input type="checkbox" className="check" checked={s.done} aria-label={`Complete ${s.title || "subtask"}`} onChange={() => set(s.id, { done: !s.done })} />
            <DraftInput label="Subtask" value={s.title} placeholder="Subtask" autoFocus={focus === s.id} save={(title) => set(s.id, { title })} onEnter={add} onRemove={() => save({ subtasks: list.filter((x) => x.id !== s.id) })} />
            <button type="button" className="icon-btn" aria-label={`Remove ${s.title || "subtask"}`} onClick={() => save({ subtasks: list.filter((x) => x.id !== s.id) })}><Icon n="x" size={13} /></button>
          </li>
        ))}
      </ul>
      <button type="button" className="plain" onClick={add}><Icon n="plus" size={14} />Add Subtask</button>
    </section>
  );
}

function Links({ i, save }: { i: Item; save: (p: Partial<Item>) => void }) {
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState("");
  const [bad, setBad] = useState(false);
  const add = (raw = url) => {
    const safe = safeUrl(raw);
    if (!safe) return setBad(true);
    save({ links: [...i.links, { id: newId(), url: safe, title: siteName(safe) }] });
    setUrl("");
    setBad(false);
    setAdding(false);
  };
  return (
    <section aria-label="Links">
      <div className="sect-head"><h2 className="t-title3">Links</h2>{i.links.length > 0 && <span className="t-callout dim">{i.links.length}</span>}</div>
      <ul>
        {i.links.map((l) => (
          <li key={l.id} className="line link">
            <span className="stack">
              <DraftInput label="Link title" value={l.title} placeholder={siteName(l.url)} save={(title) => save({ links: (store.items.get(i.id) ?? i).links.map((x) => (x.id === l.id ? { ...x, title } : x)) })} />
              <a href={l.url} target="_blank" rel="noopener noreferrer" className="t-callout" onClick={(e) => openLink(e, l.url)}><span className="sr">Open {l.title}, </span>{siteName(l.url)} <Icon n="open" size={11} /></a>
            </span>
            <button type="button" className="icon-btn" aria-label={`Remove ${l.title || "link"}`} onClick={() => save({ links: i.links.filter((x) => x.id !== l.id) })}><Icon n="x" size={13} /></button>
          </li>
        ))}
      </ul>
      {adding ? (
        <form onSubmit={(e) => (e.preventDefault(), add())} style={{ paddingTop: "0.5rem" }}>
          <label className="quick"><Icon n="link" size={14} /><span className="sr">Address</span>
            <input type="text" autoFocus value={url} placeholder="Paste an address" onChange={(e) => (setUrl(e.target.value), setBad(false))}
              onPaste={(e) => { const t = e.clipboardData.getData("text"); if (!url && t) (e.preventDefault(), setUrl(t.trim()), add(t)); }}
              onKeyDown={(e) => e.key === "Escape" && setAdding(false)} />
          </label>
          {bad && <p className="err t-callout" role="alert">Only web and email addresses can be added.</p>}
        </form>
      ) : <button type="button" className="plain" onClick={() => setAdding(true)}><Icon n="plus" size={14} />Add Link</button>}
    </section>
  );
}

/** Splits a task into equal parts, so that each can have its own place in the calendar. */
function Split({ i }: { i: Item }) {
  const [open, setOpen] = useState(false);
  const ways = [2, 3, 4, 5, 6, 8].filter((n) => i.mins / n >= 15);
  return (
    <div className="anchor split">
      <button type="button" className="plain" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>Split</button>
      {open && (
        <Pop close={() => setOpen(false)} label="Split into parts">
          {ways.map((n) => {
            const all = partLengths(i.mins, n), least = all.at(-1)!;
            return <button key={n} type="button" className="menu-item" onClick={() => (setOpen(false), splitTask(i.id, n))}><span className="grow">{n} parts</span><span className="dim">{all[0] === least ? `${duration(least)} each` : `about ${duration(least)}`}</span></button>;
          })}
          <p className="empty t-callout">{ways.length ? "This part stays where it is. The others wait under Unscheduled until you give them a time." : "A part is at least 15 min, so make the length 30 min or more first."}</p>
        </Pop>
      )}
    </div>
  );
}

/** Every part of a split task, each with its own day, time and length. */
function Parts({ i }: { i: Item }) {
  const all = partsOf(i);
  return (
    <section aria-label="Parts" className={goalClass(i.goal)}>
      <div className="sect-head"><h2 className="t-title3">Parts</h2><span className="t-callout dim">{all.filter((p) => p.done).length} of {all.length} done, {duration(all.reduce((n, p) => n + p.mins, 0))} in all</span></div>
      <ul>
        {all.map((p, k) => {
          const name = `part ${k + 1}`;
          const set = (to: Partial<Item>) => store.save([edit(p.id, { ...to, ...counted(p, to.date) })], { undo: "Changed" });
          return (
            <li key={p.id} className={`line part${p.done ? " is-done" : ""}`} aria-current={p.id === i.id ? "true" : undefined}>
              <input type="checkbox" className="check" checked={p.done} aria-label={`Complete ${name}`} onChange={() => toggleDone(p.id)} />
              <a href={href({ page: "item", id: p.id, on: null })}>Part {k + 1}</a>
              <label className="sr" htmlFor={`${p.id}-d`}>Date of {name}</label><DateField id={`${p.id}-d`} value={p.date ?? ""} onChange={(d) => set(d ? { date: d, end: null } : { date: null, start: null, end: null })} />
              <label className="sr" htmlFor={`${p.id}-t`}>Time of {name}</label><TimeField id={`${p.id}-t`} value={p.start} onChange={(start) => set(start === null || p.date ? { start } : { start, date: today() })} />
              <label className="sr" htmlFor={`${p.id}-m`}>Length of {name}</label><LengthField id={`${p.id}-m`} value={p.mins} onChange={(mins) => set({ mins })} />
              <button type="button" className="icon-btn" aria-label={`Remove ${name}`} title="Remove" disabled={p.id === i.id} onClick={() => deleteItem(p.id, null, "one")}><Icon n="x" size={13} /></button>
            </li>
          );
        })}
      </ul>
      <button type="button" className="plain" onClick={() => addPart(i.id)}><Icon n="plus" size={14} />Add Part</button>
    </section>
  );
}

export function ItemPage({ id, on }: { id: string; on: string | null }) {
  useStore();
  const ids = { date: useId(), time: useId(), end: useId(), mins: useId(), until: useId(), when: useId(), scope: useId(), alerts: useId() };
  const [scope, setScope] = useState<Scope>("one");
  /** Set once an edit has split this event from its series, until the address catches up. */
  const split = useRef<string | null>(null);
  const i = store.items.get(id);
  if (!i || i.deleted) return <main className="page"><article><p className="dim">This card was deleted.{phone ? "" : " Press Ctrl+Z to bring it back."}</p></article></main>;
  const series = !!i.repeat && i.kind === "event" && !!on;
  const date = series ? on : i.date;
  const task = i.kind === "task", inParts = partsOf(i).length > 0, body = bodyOf(i);

  /** Every edit on this page lands here. A repeating event is split first, so only the chosen days change. */
  const save = (p: Partial<Item>, merge?: string, which = scope) => {
    if (split.current && split.current !== id) return store.save([edit(split.current, p)]);
    if (!series) return store.save(cardEdits(id, p), { merge: merge && `${id}.${merge}` });
    const t = scoped(id, on, which);
    if (which !== "one" && p.date) {
      const by = daysBetween(on, p.date);
      const until = p.until === undefined ? i.until : p.until;
      p = { ...p, skip: i.skip.filter((d) => which === "all" || d >= on).map((d) => addDays(d, by)), until: until && addDays(until, by) };
    }
    if (t.id === id) {
      // Dates on the page are for the day shown. The record holds the first day of the series.
      const by = daysBetween(on, i.date!);
      if (p.date) p = { ...p, date: addDays(p.date, by) };
      if (p.end) p = { ...p, end: addDays(p.end, by) };
    }
    split.current = t.id;
    store.save([...t.edits, edit(t.id, p)], { undo: "Changed", merge: t.id === id && merge ? `${id}.${merge}` : undefined });
    if (t.id !== id) swap({ page: "item", id: t.id, on: which === "one" ? null : (p.date ?? on) });
  };
  const setDate = (d: string) => {
    const end = i.end && i.date && d ? addDays(d, daysBetween(i.date, i.end)) : null;
    if (!d) {
      if (task) save({ date: null, start: null, end: null });
      return;
    }
    save({ date: d, end, ...counted(i, d), ...(i.repeat?.freq === "month" ? { repeat: { ...i.repeat, day: Number(d.slice(8)) } } : {}) });
  };
  const setRepeat = (v: string) => {
    const m = v.match(/^([a-z]+)(\d+)$/);
    const from = date ?? today();
    const set: Partial<Item> = { date: from, until: null, repeat: m ? { freq: m[1] as Freq, every: Number(m[2]), ...(m[1] === "month" ? { day: Number(from.slice(8)) } : {}) } : null };
    if (task) repeatTask(i, set);
    else save(set, undefined, scope === "one" ? "later" : scope);
  };
  const rep = i.repeat ? `${i.repeat.freq}${i.repeat.every}` : "";
  return (
    <main className="page">
      <article>
        <h1 className="sr t-large">{titleOf(i)}</h1>
        <div>
          <DraftArea className={`title t-large${i.done ? " is-done" : ""}`} label="Title" placeholder={task ? "New task" : "New event"} focus={!i.title} value={i.title} save={(title) => save({ title }, "title")} />
          <GoalBox i={i} save={save} />
          {series && (
            <div className="row" style={{ minHeight: "2.25rem", flexWrap: "wrap" }}>
              <span className="dim" id={ids.scope}>Changes apply to</span>
              <div className="segment" role="group" aria-labelledby={ids.scope}>
                {([["one", "This Event"], ["later", "This and Later"], ["all", "All Events"]] as [Scope, string][]).map(([s, t]) => <button key={s} type="button" aria-pressed={scope === s} onClick={() => setScope(s)}>{t}</button>)}
              </div>
            </div>
          )}
          <div className="fields">
            <div><label htmlFor={ids.date}>Date</label><DateField id={ids.date} value={date ?? ""} onChange={setDate} />{task && i.date && <button type="button" className="icon-btn" aria-label="Clear date" title="Move to Unscheduled" onClick={() => setDate("")}><Icon n="x" size={13} /></button>}</div>
            <div><label htmlFor={ids.time}>Time</label><TimeField id={ids.time} value={i.start} onChange={(start) => save(start === null ? { start } : { start, end: null, ...(i.date ? {} : { date: today() }) })} />{i.start !== null && <button type="button" className="icon-btn" aria-label="Clear time" title="All day" onClick={() => save({ start: null })}><Icon n="x" size={13} /></button>}</div>
            {i.start === null && !task ? (
              <div><label htmlFor={ids.end}>Last day</label><DateField id={ids.end} min={date ?? undefined} value={(i.end && i.date && date ? addDays(date, daysBetween(i.date, i.end)) : date) ?? ""} onChange={(d) => d && date && d >= date && save({ end: d })} /></div>
            ) : (
              <>
                <div><label htmlFor={ids.mins}>Length</label><LengthField id={ids.mins} value={i.mins} onChange={(mins) => save({ mins })} />{task && !i.repeat && !inParts && <Split i={i} />}</div>
                <div className={i.start === null ? undefined : "beside-clear"}><label htmlFor={ids.until}>End time</label><EndField id={ids.until} start={i.start} mins={i.mins} onChange={(p) => save({ ...p, ...(p.start === undefined ? {} : { end: null, ...(i.date ? {} : { date: today() }) }) })} /></div>
              </>
            )}
            {!inParts && <Choice label="Repeat" value={rep} onChange={setRepeat} options={REPEATS.some(([v]) => v === rep) ? REPEATS : [...REPEATS, [rep, `Every ${i.repeat!.every} ${i.repeat!.freq}s`]]} />}
            {task && <Choice label="Energy" value={i.energy ?? ""} onChange={(v) => save({ energy: (v || null) as Energy | null })} options={[["", "Not set"], ["low", "Low"], ["medium", "Medium"], ["high", "High"]]} />}
            <Choice label="Importance" value={i.importance ?? "normal"} onChange={(v) => save({ importance: v as Importance })} options={IMPORTANCE} />
            <div><label htmlFor={ids.alerts}>Reminders</label><AlertsField id={ids.alerts} value={i.alerts} usual={usualFor(i, settings().alerts)} allDay={i.start === null} onChange={(alerts) => save({ alerts })} /></div>
            {task && <div><label htmlFor={ids.when}>Done when</label><DraftInput id={ids.when} label="Done when" className="field" placeholder="What finished looks like" value={body.doneWhen} save={(doneWhen) => save({ doneWhen }, "when")} /></div>}
          </div>
          {i.until && series && <p className="t-callout dim" style={{ paddingTop: "0.5rem" }}>Repeats until {shortDate(i.until)}</p>}
        </div>
        {inParts && <Parts i={i} />}
        <Notes value={body.notes} save={(notes) => save({ notes }, "notes")} />
        <div className="two">
          {task && <Subtasks i={body} save={save} />}
          <Links i={body} save={save} />
        </div>
      </article>
    </main>
  );
}

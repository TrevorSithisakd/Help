import { useId, useRef, useState } from "react";
import { addItem, editGoal, goalWeek, moveItem } from "../data/actions";
import { newId, store, useStore } from "../data/store";
import type { Goal, Item, Milestone } from "../data/types";
import { said } from "../planner/checkins";
import { addDays, brief, dayWord, relativeDay, shortDate, time, today, weekOf } from "../planner/dates";
import { booked, dayOf, GPS, inOrder, isLate, PARTS, stepsDone, SURE, type StepId } from "../planner/gps";
import { go, href, swap } from "../router";
import { Bar, Choice, DraftArea, DraftInput, goalName, Icon, Pop, titleOf } from "./bits";
import { DateField, Month, TimeField } from "./pickers";
import { Steps } from "./Steps";

/** When a milestone is due. Pressing it opens the calendar. */
function When({ m, set }: { m: Milestone; set: (date: string) => void }) {
  const [open, setOpen] = useState(false), button = useRef<HTMLButtonElement>(null);
  const wk = weekOf(today()), day = dayOf(m), late = isLate(m);
  const says = day ? relativeDay(day) : !m.week ? "Choose a date" : m.week === wk ? "This week" : m.week === addDays(wk, 7) ? "Next week" : `Week of ${shortDate(m.week).slice(4)}`;
  return (
    <div className="anchor when">
      <button ref={button} type="button" className={`t-callout ${late ? "late-week" : m.week === wk && !m.done ? "tag" : "dim"}`} title="Choose a date" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon n="calendar" size={13} /><span>{late ? `Late, ${day ? dayWord(day) : `w${says.slice(1)}`}` : says}<span className="sr">, choose a date for {m.title || "this milestone"}</span></span>
      </button>
      {open && <Pop close={() => setOpen(false)} label="Calendar" left><Month value={day ?? ""} at={m.week} enter pick={(d) => (set(d), setOpen(false), button.current?.focus())} /></Pop>}
    </div>
  );
}

export function Milestones({ g }: { g: Goal }) {
  const id = g.id;
  const [focus, setFocus] = useState<string | null>(null);
  const fresh = () => store.goals.get(id)!.milestones;
  const setM = (m: string, p: Partial<Milestone>) => editGoal(id, { milestones: fresh().map((x) => (x.id === m ? { ...x, ...p } : x)) });
  /** The next one starts a week after the last, on the same day if that one has a day. */
  const addM = () => {
    const m = newId(), last = inOrder(fresh().filter((x) => x.week)).at(-1), day = last && dayOf(last);
    editGoal(id, { milestones: [...fresh(), { id: m, title: "", week: last ? addDays(last.week!, 7) : weekOf(today()), ...(day ? { date: addDays(day, 7) } : {}), done: false }] });
    setFocus(m);
  };
  return (
    <>
        <ul>
          {inOrder(g.milestones).map((m) => (
            <li key={m.id} className={`line link${m.done ? " is-done" : ""}`}>
              <input type="checkbox" className="check" checked={m.done} aria-label={`Complete ${m.title || "milestone"}`} onChange={() => setM(m.id, { done: !m.done })} />
              <span className="stack">
                <DraftInput label="Milestone" value={m.title} placeholder="Milestone" autoFocus={focus === m.id} save={(title) => setM(m.id, { title })} onEnter={addM} onRemove={() => editGoal(id, { milestones: fresh().filter((x) => x.id !== m.id) })} />
                <When m={m} set={(date) => setM(m.id, { date, week: weekOf(date) })} />
              </span>
            </li>
          ))}
        </ul>
        <button type="button" className="plain" onClick={addM}><Icon n="plus" size={14} />Add Milestone</button>
    </>
  );
}

/** Everything a goal stands on, at a glance. Each line opens the step it is about. */
export function GpsCard({ g }: { g: Goal }) {
  const done = stepsDone(g);
  return (
    <section aria-label="GPS Goal System">
      <div className="sect-head"><h2 className="t-title3">GPS Goal System</h2><span className="t-callout dim">{done} of {GPS.length}</span></div>
      <div className="gps">
        {PARTS.map((part, k) => (
          <div key={part}>
            <h3 className="t-callout dim">{part}</h3>
            <ul>
              {GPS.filter((s) => s.part === part).map((s) => {
                const says = s.says(g);
                return <li key={s.id}><a href={href({ page: "gps", id: g.id, step: k + 1 })}><span className={`state${says ? " on" : ""}`}>{says ? <Icon n="check" size={12} label="Done" /> : null}</span><span className="grow"><b>{s.name}</b><span className="t-callout dim">{brief(says) || "Not yet"}</span></span></a></li>;
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

/** A task with its day and time, for the lists in check-ins. */
export function Booked({ i, remove }: { i: Item; remove?: () => void }) {
  const id = useId(), put = (p: { date?: string | null; start?: number | null }) => moveItem(i.id, null, { date: i.date, start: i.start, ...p }, "one");
  return (
    <li className="line booked" data-booked={i.id} aria-label={titleOf(i)}>
      <a className="grow" href={href({ page: "item", id: i.id, on: null })}>{titleOf(i)}</a>
      <label className="sr" htmlFor={`${id}d`}>Day</label><DateField id={`${id}d`} value={i.date ?? ""} onChange={(d) => put({ date: d || null, ...(d ? {} : { start: null }) })} />
      <label className="sr" htmlFor={`${id}t`}>Time</label><TimeField id={`${id}t`} value={i.start} onChange={(start) => put({ start, ...(i.date ? {} : { date: today() }) })} />
      {remove && <button type="button" className="icon-btn" aria-label={`Remove ${titleOf(i)}`} title="Remove" onClick={remove}><Icon n="x" size={14} /></button>}
    </li>
  );
}
/** Adds a task for a goal on a day. The day and time can be changed right after. */
export function AddBooked({ goal, day, label, placeholder, added }: { goal: string; day: string; label: string; placeholder: string; added?: (i: Item) => void }) {
  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      const f = e.currentTarget.elements.namedItem("t") as HTMLInputElement, title = f.value.trim();
      if (!title) return;
      f.value = "";
      const i = addItem({ title, goal, date: day });
      added?.(i);
    }}>
      <div className="row"><label className="quick grow"><Icon n="plus" size={14} /><span className="sr">{label}</span><input name="t" type="text" placeholder={placeholder} /></label><button type="submit" className="btn">Add</button></div>
    </form>
  );
}

const SURES: [string, string][] = [["", "Choose"], ...Array.from({ length: 11 }, (_, k): [string, string] => [String(100 - k * 10), `${100 - k * 10}%`])];
/** The place to fill in one step. The same everywhere, and it always changes the goal's own card. */
export function GpsField({ g, step }: { g: Goal; step: StepId }) {
  const id = useId(), ask = GPS.find((s) => s.id === step)!.ask;
  const text = (f: "why" | "keep" | "small" | "checker" | "checkWhen" | "hurdle" | "plan" | "measure", label: string, placeholder: string) =>
    <DraftArea className="why inp" label={label} placeholder={placeholder} value={g[f] ?? ""} save={(v) => editGoal(g.id, { [f]: v }, `${g.id}.${f}`)} />;
  if (step === "what") return (
    <div className="stack-in">
      <DraftInput label="Goal name" className="inp" placeholder="Name your goal" value={g.name} save={(name) => editGoal(g.id, { name }, `${g.id}.name`)} />
      <DraftInput label="Success looks like" className="inp" placeholder="A result you can check, with a number in it" value={g.measure} save={(measure) => editGoal(g.id, { measure }, `${g.id}.measure`)} />
      <div className="row due-row"><label className="dim" htmlFor={id}>Due</label><DateField id={id} value={g.due ?? ""} onChange={(d) => editGoal(g.id, { due: d || null })} /></div>
    </div>
  );
  if (step === "why") {
    const star = said("life", "", "north");
    return <>{star && <p className="dim">Your North Star: {star}</p>}{text("why", ask, "What changes for you when this is done?")}</>;
  }
  if (step === "keep") return text("keep", ask, "Sunday with my family, eight hours of sleep");
  if (step === "small") return text("small", ask, "Open the project and fix one line");
  if (step === "moves") return <Milestones g={g} />;
  if (step === "ifthen") return <div><div className="if-then"><strong>If</strong>{text("hurdle", "If", "I get home late")}</div><div className="if-then"><strong>Then</strong>{text("plan", "Then", "I do 10 minutes before bed")}</div></div>;
  if (step === "sure") {
    const pick = (f: "works" | "doIt", label: string) => <Choice label={label} value={g[f] === null ? "" : String(g[f])} options={SURES} onChange={(v) => editGoal(g.id, { [f]: v ? Number(v) : null })} />;
    const low = (g.works ?? 100) < SURE ? "Under 80% that it works. Change the milestones until you’re surer." : (g.doIt ?? 100) < SURE ? "Under 80% that you’ll do it. Make the steps smaller, or ask someone to check." : "";
    return <><div className="sures">{pick("works", "The plan works")}{pick("doIt", "I’ll do it")}</div>{low && <p role="status"><b>{low}</b></p>}</>;
  }
  if (step === "progress") {
    const w = goalWeek(g.id), n = g.milestones.length;
    return <div className="stack-in"><p>Help counts it for you: {w.total ? `${w.done} of ${w.total} tasks done this week` : "no tasks this week yet"}{n ? `, and ${g.milestones.filter((m) => m.done).length} of ${n} milestones` : ""}.</p>{w.total > 0 && <Bar {...w} />}<p className="dim">You see it beside the goal every day, and the Weekly Reset asks how it’s going.</p></div>;
  }
  if (step === "when") {
    const list = booked(g.id);
    return <div className="stack-in">{list.length > 0 && <ul>{list.slice(0, 3).map((i) => !i.repeat && i.kind === "task" ? <Booked key={i.id} i={i} /> : <li key={i.id} className="line"><a className="grow" href={href({ page: "item", id: i.id, on: null })}>{titleOf(i)}</a><span className="t-callout dim">{i.date! < today() ? "Repeats" : relativeDay(i.date!)}{i.start === null ? "" : `, ${time(i.start)}`}</span></li>)}</ul>}{list.length > 3 && <p className="dim t-callout">And {list.length - 3} more</p>}<AddBooked goal={g.id} day={addDays(today(), 1)} label="Add a task for it" placeholder="What will you do for it?" /></div>;
  }
  return <div className="sures who"><div>{text("checker", "Who checks it", "Sam, or a friend")}</div><div>{text("checkWhen", "When they check", "Fridays at 6 pm")}</div></div>;
}

/** Takes a goal through the ten steps, a part at a time. */
export function GpsPage({ id, step }: { id: string; step: number }) {
  useStore();
  const g = store.goals.get(id);
  if (!g || g.deleted) return <main className="page"><article><p className="dim">This goal was deleted.</p></article></main>;
  const at = Math.min(step, PARTS.length), part = PARTS[at - 1];
  const HINT = { Goal: "What you want, and why it’s worth it.", Plan: "How you’ll get there, also when it’s hard.", System: "What keeps it going when you don’t feel like it." };
  return (
    <Steps name={`GPS for ${goalName(id)}`} steps={PARTS} step={at} to={(n) => swap({ page: "gps", id, step: n })} hint={HINT[part]} done={{ label: "Done", run: () => go({ page: "goal", id }) }}>
      {GPS.filter((s) => s.part === part).map((s) => (
        <section key={s.id} aria-label={s.name} className={`q g-${g.colour}`}>
          <h2 className="t-title3">{s.ask}</h2>
          {s.id === "sure" && <p className="dim">Under 80% on either means the plan has to change.</p>}
          <GpsField g={g} step={s.id} />
        </section>
      ))}
    </Steps>
  );
}

import { useEffect, useRef, useState } from "react";
import { activeGoals, addGoal, goalWeek, liveGoals } from "../data/actions";
import { settings } from "../data/settings";
import { useStore } from "../data/store";
import { addDays, addMonths, dayNum, duration, longDate, monthName, monthOf, today, weekOf } from "../planner/dates";
import { dueNow, NAMES } from "../planner/checkins";
import { goalSignal } from "../planner/signal";
import { unscheduled } from "../planner/select";
import { go, href, lastView, type Route } from "../router";
import { setUi, useUi } from "../ui";
import { Avatar, Bar, goalName, Icon, Pop, Signal } from "./bits";
import { QuickAdd, TaskRow } from "./TaskRow";

export function Goals({ route }: { route: Route }) {
  const goals = activeGoals();
  const more = liveGoals().length - goals.length, due = dueNow();
  return (
    <section aria-label="Goals">
      <div className="side-head">
        <h2><a className="head-link" href="#/goals" title="All Goals" aria-current={route.page === "goals" ? "page" : undefined}>Goals</a></h2>
        <button type="button" className="icon-btn" aria-label="Add Goal" title="Add Goal" onClick={() => go({ page: "goal", id: addGoal().id })}><Icon n="plus" size={15} /></button>
      </div>
      {!goals.length && <p className="empty">Add up to three goals. Your tasks can then count towards them.</p>}
      {goals.map((g) => {
        const w = goalWeek(g.id);
        return (
          <a key={g.id} className={`goal-link g-${g.colour}`} href={href({ page: "goal", id: g.id })} aria-current={route.page === "goal" && route.id === g.id ? "page" : undefined}>
            <span className="row"><span className="dot" /><strong>{goalName(g.id)}</strong><span className="t-callout dim">{w.total ? `${w.done} of ${w.total}` : goalSignal(g).word === "Nothing planned" ? "" : "No tasks"}</span></span>
            <Bar {...w} />
            <Signal g={g} />
          </a>
        );
      })}
      {liveGoals().length > 0 && <a className="goal-link dim" href="#/goals">{more ? `${more} more ${more === 1 ? "goal" : "goals"}` : "All Goals"}</a>}
      <a className={`goal-link checks${due ? " is-due" : ""}`} href={href({ page: "check", kind: due, step: 1 })} aria-current={route.page === "check" ? "page" : undefined}><Icon n="check-in" size={14} />{due ? NAMES[due] : "Check-Ins"}</a>
    </section>
  );
}

export function MiniMonth({ date, page }: { date: string; page: "day" | "week" | "month" }) {
  const first = monthOf(date);
  const start = weekOf(first);
  const weeks = weekOf(addDays(addMonths(first, 1), -1)) === addDays(start, 35) ? 6 : 5;
  const wk = weekOf(date), now = today();
  const to = page === "month" ? "day" : page;
  return (
    <nav className="mini t-callout" aria-label={monthName(date)}>
      {["M", "T", "W", "T", "F", "S", "S"].map((d, k) => <span key={k} className="t-sub dim" aria-hidden>{d}</span>)}
      {Array.from({ length: weeks * 7 }, (_, k) => {
        const d = addDays(start, k);
        const cls = [weekOf(d) === wk && "wk", k % 7 === 0 && "first", k % 7 === 6 && "last", d === now && "now", d.slice(0, 7) !== date.slice(0, 7) && "dim"].filter(Boolean).join(" ");
        return <a key={d} className={cls} href={href({ page: to, date: d })} aria-label={longDate(d)}><span>{dayNum(d)}</span></a>;
      })}
    </nav>
  );
}

/** The one place to add from. It opens in the sidebar, above the tasks that have no date. */
function Add({ day }: { day: string }) {
  const { adding } = useUi();
  const [kind, setKind] = useState<"task" | "event">("task");
  const box = useRef<HTMLDivElement>(null);
  const close = () => setUi({ adding: false });
  useEffect(() => void (adding && box.current?.scrollIntoView({ block: "nearest" })), [adding]);
  useEffect(() => close, []);
  return (
    <div className="add" ref={box}>
      <button type="button" className="btn" title="Add (N)" aria-haspopup="dialog" aria-expanded={adding} onClick={() => setUi({ adding: !adding })}><Icon n="plus" size={15} />Add</button>
      {adding && (
        <Pop close={close} label="Add">
          <div className="segment" role="group" aria-label="Kind">
            {(["task", "event"] as const).map((k) => <button key={k} type="button" className="grow" aria-pressed={kind === k} onClick={() => setKind(k)}>{k === "task" ? "Task" : "Event"}</button>)}
          </div>
          <QuickAdd key={kind} kind={kind} day={day} focus onAdded={close} />
          <p className="t-sub dim">Add a day, a time, a length like “45 min”, “every week”, or # and the start of a goal’s name.</p>
        </Pop>
      )}
    </div>
  );
}

const FIRST = 50;
export function Sidebar({ route, over }: { route: Route; over: boolean }) {
  useStore();
  const { filter } = useUi();
  const [all, setAll] = useState(false);
  const me = settings(), name = me.name.trim();
  const view = "date" in route ? route : lastView;
  const loose = unscheduled(filter);
  const shown = all ? loose : loose.slice(0, FIRST);
  return (
    <aside className={`sidebar glass${over ? " over" : ""}`} aria-label="Sidebar" onClick={(e) => over && (e.target as Element).closest("a") && setUi({ sidebar: false })}>
      <Goals route={route} />
      <MiniMonth date={view.date} page={view.page} />
      <section aria-label="Unscheduled">
        <div className="side-head"><h2>Unscheduled</h2>{loose.length > 0 && <span className="t-callout dim">{duration(loose.reduce((n, i) => n + i.mins, 0))}</span>}</div>
        <Add day={view.date} />
        <ul className="tasks" data-list="unscheduled">
          {shown.map((i) => <TaskRow key={i.id} i={i} />)}
          {!loose.length && <li className="dim">Tasks with no date wait here. Drag one onto a day to plan it.</li>}
        </ul>
        {loose.length > shown.length && <button type="button" className="plain" style={{ paddingLeft: "0.5rem" }} onClick={() => setAll(true)}>Show {loose.length - shown.length} More</button>}
      </section>
      <div className="side-foot"><a href={href({ page: "settings", part: null })} title="Settings (Ctrl+,)" aria-current={route.page === "settings" ? "page" : undefined}>
        {name || me.photo ? <><Avatar name={name} photo={me.photo} /><span className="grow">{name || "Settings"}</span><Icon n="gear" />{name && <span className="sr">, Settings</span>}</> : <><Icon n="gear" /><span className="grow">Settings</span></>}
      </a></div>
    </aside>
  );
}

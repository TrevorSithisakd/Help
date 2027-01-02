import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Bar, Extras, goalClass, goalName, Icon, Signal, titleOf } from "../components/bits";
import { TaskRow } from "../components/TaskRow";
import { activeGoals, goalWeek } from "../data/actions";
import { useStore } from "../data/store";
import { duration, nowMins, time, today } from "../planner/dates";
import { dayTasks, NO_FILTER, occurrences, unscheduled, type Occ } from "../planner/select";
import { DueCard } from "../pages/checkins/CheckPage";
import { href, scrolls } from "../router";
import { setUi } from "../ui";

const EventRow = ({ o }: { o: Occ }) => (
  <li className={`task event ${goalClass(o.item.goal)}`} data-event={o.item.id}>
    <span className="mark" aria-hidden />
    <a href={href({ page: "item", id: o.item.id, on: o.item.repeat ? o.on : null })}>
      <span className="grow"><b>{titleOf(o.item)}</b><span className="meta t-sub"><Extras i={o.item} />{o.start !== null && <span>{duration(o.mins)}</span>}</span></span>
      <span className="when t-callout">{o.start === null ? "All day" : time(o.start)}</span>
    </a>
  </li>
);

function Fold({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section aria-label={title.split(",")[0]}>
      <button type="button" className="fold dim" aria-expanded={open} onClick={() => setOpen(!open)}><Icon n={open ? "down" : "right"} size={16} />{title}</button>
      {open && children}
    </section>
  );
}

/** The phone's home: this week's goals, then today in order, with the time now marked and gaps shown. */
export function TodayPage() {
  useStore();
  const [, tick] = useState(0);
  const [late, setLate] = useState(20);
  const [loose, setLoose] = useState(50);
  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  useLayoutEffect(() => void (page.current!.scrollTop = scrolls.get("today") ?? 0), []);
  const day = today(), now = nowMins();
  const t = dayTasks(day, NO_FILTER), free = unscheduled(NO_FILTER), goals = activeGoals();
  const events = occurrences(day, day, NO_FILTER).filter((o) => o.item.kind === "event");
  const over = (o: Occ) => o.start !== null && o.start + o.mins <= now;
  const past = events.filter(over);
  type Row = { key: string; start: number | null; end: number; row: ReactNode };
  const rows: Row[] = [
    ...events.filter((o) => !over(o)).map((o) => ({ key: o.key, start: o.start, end: (o.start ?? 0) + o.mins, row: <EventRow key={o.key} o={o} /> })),
    ...t.open.map((i) => ({ key: i.id, start: i.start, end: (i.start ?? 0) + i.mins, row: <TaskRow key={i.id} i={i} /> })),
  ];
  const any = rows.filter((r) => r.start === null), timed = rows.filter((r) => r.start !== null).sort((a, b) => a.start! - b.start!);
  const list: ReactNode[] = any.map((r) => r.row);
  // Free time is counted from now on, between one thing ending and the next starting.
  let end = now, marked = false;
  const mark = (gap: number) => {
    marked = true;
    list.push(<li key="now" className="now-row t-callout"><strong>{time(now).slice(0, -3)}</strong><i />{gap >= 30 && <span>{duration(gap)} free</span>}</li>);
  };
  for (const r of timed) {
    const gap = r.start! - end;
    if (!marked && r.start! > now) mark(gap);
    else if (marked && gap >= 60) list.push(<li key={`gap${r.key}`} className="gap-row dim">{duration(gap)} free</li>);
    list.push(r.row);
    end = Math.max(end, r.end);
  }
  if (timed.length && !marked) mark(0);
  const earlier = past.length + t.done.length;
  return (
    <main ref={page} className="page today-page" onScroll={(e) => scrolls.set("today", e.currentTarget.scrollTop)}><article>
      {goals.length > 0 ? (
        <section aria-label="Goals" className="goal-strip">
          {goals.map((g) => <a key={g.id} className={`g-${g.colour}`} href={href({ page: "goal", id: g.id })}><strong className="t-callout">{goalName(g.id)}</strong><span><Signal g={g} short /><Bar {...goalWeek(g.id)} /></span></a>)}
        </section>
      ) : <a className="goal-strip empty-goals dim" href="#/goals">Add up to three goals. Your tasks can then count towards them.</a>}
      <DueCard />
      {t.overdue.length > 0 && (
        <section aria-label="Overdue">
          <div className="row"><h2 className="t-title3 late-head grow">Overdue</h2><button type="button" className="plain settle-now" onClick={() => setUi({ settling: true })}>Settle</button></div>
          <ul data-list="overdue">{t.overdue.slice(0, late).map((i) => <TaskRow key={i.id} i={i} late />)}</ul>
          {t.overdue.length > late && <button type="button" className="plain" onClick={() => setLate(1e9)}>Show {t.overdue.length - late} More</button>}
        </section>
      )}
      <section aria-label="Today">
        {t.overdue.length > 0 && <h2 className="t-title3">Today</h2>}
        {list.length > 0 ? <ul data-list="day">{list}</ul> : <p className="dim">Nothing {earlier ? "left" : "planned"} for today. Tap + to add something.</p>}
      </section>
      <div>
        {earlier > 0 && <Fold title={`Earlier, ${earlier} ${earlier === 1 ? "item" : "items"}`}><ul data-list="done">{past.map((o) => <EventRow key={o.key} o={o} />)}{t.done.map((i) => <TaskRow key={i.id} i={i} />)}</ul></Fold>}
        <Fold title={`Unscheduled, ${free.length} ${free.length === 1 ? "task" : "tasks"}`}>
          <ul data-list="unscheduled">{free.slice(0, loose).map((i) => <TaskRow key={i.id} i={i} />)}{!free.length && <li className="dim">Tasks with no date wait here.</li>}</ul>
          {free.length > loose && <button type="button" className="plain" onClick={() => setLoose(1e9)}>Show {free.length - loose} More</button>}
        </Fold>
      </div>
    </article></main>
  );
}

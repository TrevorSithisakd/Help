import { useEffect, useRef, useState } from "react";
import { deleteGoal, liveGoals, toggleDone } from "../data/actions";
import { store, useStore } from "../data/store";
import { desktop, windowButton } from "../desktop";
import { NAMES } from "../planner/checkins";
import { addDays, addMonths, longDate, monthName, relativeDay, time, today } from "../planner/dates";
import { filterOn, LENGTHS, NO_FILTER, NO_GOAL, partName, partsOf, search, type Filter } from "../planner/select";
import { back, go, href, type Route, type View } from "../router";
import { setUi, toast, useUi } from "../ui";
import { askToUpdate } from "../update";
import { goalClass, goalName, Icon, Pop, titleOf } from "./bits";
import { removeItem } from "./CardMenu";

export const move = (r: { page: View; date: string }, by: 1 | -1) =>
  go({ page: r.page, date: r.page === "month" ? addMonths(r.date, by, 1) : addDays(r.date, by * (r.page === "week" ? 7 : 1)) });

function Search() {
  useStore();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [hot, setHot] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const found = q.trim() ? searchRows(q) : null;
  const rows = found?.rows ?? [];
  const leave = () => (setOpen(false), setQ(""), input.current?.blur());
  return (
    <div className="search">
      <Icon n="search" size={14} />
      <input ref={input} id="search" type="search" aria-label="Search" placeholder="Search" title="Search (Ctrl+F)" value={q} onFocus={() => setOpen(true)} onChange={(e) => (setQ(e.target.value), setHot(0), setOpen(true))}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") (e.preventDefault(), setHot(Math.min(hot + 1, rows.length - 1)));
          if (e.key === "ArrowUp") (e.preventDefault(), setHot(Math.max(hot - 1, 0)));
          if (e.key === "Enter" && rows[hot]) ((location.hash = rows[hot].to), leave());
          if (e.key === "Escape") leave();
        }} />
      {open && found && (
        <Pop close={() => setOpen(false)} label="Search results">
          <div data-results={rows.length}>
            {rows.map((r, k) => <a key={r.id} className={`menu-item ${r.cls}${k === hot ? " hot" : ""}`} href={r.to} onClick={leave}><span className="dot" /><span className="grow"><b style={{ display: "block", fontWeight: 600 }}>{r.name}</b><span className="t-sub dim">{r.sub}</span></span></a>)}
            {!rows.length && <p className="empty">Nothing matches “{q}”.</p>}
            {found.more > 0 && <p className="empty t-callout">Showing 40 of {found.more + 40}. Add a word to narrow it down.</p>}
          </div>
        </Pop>
      )}
    </div>
  );
}

export function FilterMenu() {
  useStore();
  const { filter } = useUi();
  const [open, setOpen] = useState(false);
  const on = filterOn(filter);
  const flip = <K extends keyof Filter>(k: K, v: Filter[K][number]) => {
    const list = filter[k] as string[];
    setUi({ filter: { ...filter, [k]: list.includes(v) ? list.filter((x) => x !== v) : [...list, v] } });
  };
  const row = <K extends keyof Filter>(k: K, v: Filter[K][number], label: string, cls = "") => (
    <label key={v} className={`menu-item ${cls}`}><input type="checkbox" className="check" checked={(filter[k] as string[]).includes(v)} onChange={() => flip(k, v)} /><span className="grow">{label}</span></label>
  );
  return (
    <div className="anchor">
      <button type="button" className={`icon-btn${on ? " on count" : ""}`} aria-label={on ? `Filter, ${on} on` : "Filter"} title="Filter" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}><Icon n="filter" />{on > 0 && <span>{on}</span>}</button>
      {open && (
        <Pop close={() => setOpen(false)} label="Filter">
          <h2>Goal</h2>
          {liveGoals().filter((g) => g.status !== "done").map((g) => row("goals", g.id, goalName(g.id), `g-${g.colour}`))}
          {row("goals", NO_GOAL, "No goal", "g-none")}
          <h2>Energy</h2>
          {row("energy", "low", "Low")}{row("energy", "medium", "Medium")}{row("energy", "high", "High")}
          <h2>Length</h2>
          {LENGTHS.map(([v, t]) => row("length", v, t))}
          {on > 0 && <button type="button" className="menu-item" onClick={() => setUi({ filter: NO_FILTER })}>Show Everything</button>}
        </Pop>
      )}
    </div>
  );
}

/** Add lives in the sidebar. This one stands in for it while the sidebar is hidden, and opens it there. */
const Add = () => <button type="button" className="btn main" title="Add (N)" onClick={() => setUi({ sidebar: true, adding: true })}><Icon n="plus" size={15} />Add</button>;

export function Saved() {
  const s = useStore();
  return <span className={`t-callout ${s.failed ? "err" : "dim"}`} role="status">{s.failed ? "Couldn’t save. Trying again." : s.saving ? "Saving" : "Saved"}</span>;
}

/** Deletes the open task, event or goal, then goes back. */
export function removeOpen(route: Route) {
  store.settle();
  const item = route.page === "item" ? store.items.get(route.id) : null, goal = route.page === "goal" ? store.goals.get(route.id) : null;
  if (item && !item.deleted) {
    const on = route.page === "item" ? route.on : null;
    removeItem(item, on, back);
  } else if (goal) (deleteGoal(goal.id), toast(`Deleted “${goalName(goal.id)}”. Its tasks are kept.`, true), back());
}

/** What a search finds, ready to show as links. */
export function searchRows(q: string) {
  const found = search(q);
  return {
    more: found.items.length - 40,
    rows: [...found.goals.map((g) => ({ id: g.id, to: href({ page: "goal", id: g.id }), cls: `g-${g.colour}`, name: goalName(g.id), sub: "Goal" })), ...found.items.slice(0, 40).map((i) => ({ id: i.id, to: href({ page: "item", id: i.id, on: i.repeat && i.kind === "event" ? i.date : null }), cls: goalClass(i.goal), name: titleOf(i), sub: `${goalName(i.goal)}, ${partName(i) ? `${partName(i)}, ` : ""}${i.date ? relativeDay(i.date) + (i.start === null ? "" : `, ${time(i.start)}`) : "Unscheduled"}` }))],
  };
}

export function Toolbar({ route, sidebar }: { route: Route; sidebar: boolean }) {
  useStore();
  const ui = useUi();
  const cal = "date" in route ? route : null;
  const item = route.page === "item" ? store.items.get(route.id) : null;
  const live = item && !item.deleted ? item : null;
  const goal = route.page === "goal" ? store.goals.get(route.id) : null;
  useEffect(() => {
    if (!store.failed) return;
    const t = setInterval(() => void store.flush(), 3000);
    return () => clearInterval(t);
  }, [store.failed]);
  const title = cal ? (cal.page === "day" ? longDate(cal.date) : `${monthName(cal.date)} ${cal.date.slice(0, 4)}`) : item ? (item.kind === "task" ? "Task" : "Event") : goal ? "Goal" : route.page === "goals" ? "Goals" : route.page === "settings" ? "Settings" : route.page === "check" ? (route.kind ? NAMES[route.kind] : "Check-Ins") : route.page === "gps" ? "GPS Goal System" : "Card";
  const remove = () => removeOpen(route);
  const word = cal?.page === "day" ? "Day" : cal?.page === "month" ? "Month" : "Week";
  return (
    <header className={`toolbar glass${desktop ? " desktop" : ""}`} data-tauri-drag-region>
      <button type="button" className="icon-btn dim" aria-label={sidebar ? "Hide Sidebar" : "Show Sidebar"} title={sidebar ? "Hide Sidebar" : "Show Sidebar"} aria-pressed={sidebar} onClick={() => setUi({ sidebar: !sidebar })}><Icon n="panel" size={18} /></button>
      {!cal && <button type="button" className="icon-btn" style={{ background: "var(--fill)" }} aria-label="Back" title="Back" onClick={back}><Icon n="left" /></button>}
      {cal ? <h1 className="t-title2" data-tauri-drag-region>{title}</h1> : <span className="t-title2" data-tauri-drag-region>{title}</span>}
      {cal && (
        <div className="group" role="group" aria-label="Move through time">
          <button type="button" aria-label={`Previous ${word}`} title={`Previous ${word}`} onClick={() => move(cal, -1)}><Icon n="left" /></button>
          <button type="button" title="Today (T)" onClick={() => go({ page: cal.page, date: today() })}>Today</button>
          <button type="button" aria-label={`Next ${word}`} title={`Next ${word}`} onClick={() => move(cal, 1)}><Icon n="right" /></button>
        </div>
      )}
      <span className="grow" data-tauri-drag-region style={{ alignSelf: "stretch" }} />
      {ui.update && <button type="button" className="btn update" title={`Version ${ui.update.version} is ready to install`} onClick={askToUpdate}>Update</button>}
      {cal ? (
        <>
          <nav className="segment" aria-label="Calendar view">
            {(["day", "week", "month"] as View[]).map((v) => <a key={v} href={href({ page: v, date: cal.date })} aria-current={cal.page === v ? "page" : undefined} title={`${v[0].toUpperCase() + v.slice(1)} (${v[0].toUpperCase()})`}>{v[0].toUpperCase() + v.slice(1)}</a>)}
          </nav>
          <FilterMenu />
          <Search />
          {!sidebar && <Add />}
        </>
      ) : (
        <>
          {(live || goal || route.page === "check" || route.page === "gps") && <Saved />}
          <Search />
          {(live || (goal && !goal.deleted)) && <button type="button" className="icon-btn" aria-label={live ? `Delete ${live.kind === "task" ? "Task" : "Event"}` : "Delete Goal"} title="Delete" onClick={remove}><Icon n="trash" /></button>}
          {live?.kind === "task" && <button type="button" className={`btn${live.done ? "" : " main"}`} onClick={() => (store.settle(), toggleDone(live.id))}>{live.done ? "Mark Not Done" : partsOf(live).length ? "Mark Part Done" : "Mark Done"}</button>}
          {!live && !sidebar && <Add />}
        </>
      )}
      {desktop && (
        <div className="win">
          <button type="button" aria-label="Minimize" onClick={() => windowButton("minimize")}><Icon n="min" size={14} /></button>
          <button type="button" aria-label="Maximize" onClick={() => windowButton("toggleMaximize")}><Icon n="max" size={14} /></button>
          <button type="button" aria-label="Close" onClick={() => windowButton("close")}><Icon n="x" size={14} /></button>
        </div>
      )}
      <span className="sr" aria-live="polite">{ui.toast?.text}</span>
    </header>
  );
}

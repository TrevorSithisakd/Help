import { useEffect, useRef, useState } from "react";
import { deleteGoal, deleteItem, liveGoals, toggleDone } from "../data/actions";
import { store, useStore } from "../data/store";
import { desktop, windowButton } from "../desktop";
import { addDays, addMonths, longDate, monthName, relativeDay, time, today } from "../planner/dates";
import { filterOn, LENGTHS, NO_FILTER, NO_GOAL, search, type Filter } from "../planner/select";
import { back, go, href, lastView, type Route, type View } from "../router";
import { setUi, toast, useUi } from "../ui";
import { askToUpdate } from "../update";
import { goalClass, goalName, Icon, Pop, titleOf } from "./bits";
import { withScope } from "./drag";
import { QuickAdd } from "./TaskRow";

export const move = (r: { page: View; date: string }, by: 1 | -1) =>
  go({ page: r.page, date: r.page === "month" ? addMonths(r.date, by, 1) : addDays(r.date, by * (r.page === "week" ? 7 : 1)) });

function Search() {
  useStore();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [hot, setHot] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const found = q.trim() ? search(q) : null;
  const rows = found ? [...found.goals.map((g) => ({ id: g.id, to: href({ page: "goal", id: g.id }), cls: `g-${g.colour}`, name: goalName(g.id), sub: "Goal" })), ...found.items.slice(0, 40).map((i) => ({ id: i.id, to: href({ page: "item", id: i.id, on: i.repeat && i.kind === "event" ? i.date : null }), cls: goalClass(i.goal), name: titleOf(i), sub: `${goalName(i.goal)}, ${i.date ? relativeDay(i.date) + (i.start === null ? "" : `, ${time(i.start)}`) : "Unscheduled"}` }))] : [];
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
            {found.items.length > 40 && <p className="empty t-callout">Showing 40 of {found.items.length}. Add a word to narrow it down.</p>}
          </div>
        </Pop>
      )}
    </div>
  );
}

function FilterMenu() {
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

function Add({ day }: { day: string }) {
  const { adding } = useUi();
  const [kind, setKind] = useState<"task" | "event">("task");
  const close = () => setUi({ adding: false });
  return (
    <div className="anchor">
      <button type="button" className="btn main" title="Add (N)" aria-haspopup="dialog" aria-expanded={adding} onClick={() => setUi({ adding: !adding })}><Icon n="plus" size={15} />Add</button>
      {adding && (
        <Pop close={close} label="Add" pad>
          <div style={{ display: "grid", gap: "0.75rem", width: "20rem", maxWidth: "80vw" }}>
            <div className="segment" role="group" aria-label="Kind">
              {(["task", "event"] as const).map((k) => <button key={k} type="button" className="grow" aria-pressed={kind === k} onClick={() => setKind(k)}>{k === "task" ? "Task" : "Event"}</button>)}
            </div>
            <QuickAdd key={kind} kind={kind} day={day} focus onAdded={close} />
            <p className="t-sub dim">Add a day, a time, a length like “45 min”, “every week”, or # and the start of a goal’s name.</p>
          </div>
        </Pop>
      )}
    </div>
  );
}

function Saved() {
  const s = useStore();
  return <span className={`t-callout ${s.failed ? "err" : "dim"}`} role="status">{s.failed ? "Couldn’t save. Trying again." : s.saving ? "Saving" : "Saved"}</span>;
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
  const title = cal ? (cal.page === "day" ? longDate(cal.date) : `${monthName(cal.date)} ${cal.date.slice(0, 4)}`) : item ? (item.kind === "task" ? "Task" : "Event") : goal ? "Goal" : route.page === "goals" ? "Goals" : "Card";
  const remove = () => {
    store.settle();
    if (live) {
      const on = route.page === "item" ? route.on : null;
      withScope(live, on, "Delete", (s) => (deleteItem(live.id, on, s), toast(`Deleted “${titleOf(live)}”`, true), back()), true);
    } else if (goal) (deleteGoal(goal.id), toast(`Deleted “${goalName(goal.id)}”. Its tasks are kept.`, true), back());
  };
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
      {ui.update && <button type="button" className="btn" title={`Version ${ui.update} is ready to install`} onClick={askToUpdate}>Update</button>}
      {cal ? (
        <>
          <nav className="segment" aria-label="Calendar view">
            {(["day", "week", "month"] as View[]).map((v) => <a key={v} href={href({ page: v, date: cal.date })} aria-current={cal.page === v ? "page" : undefined} title={`${v[0].toUpperCase() + v.slice(1)} (${v[0].toUpperCase()})`}>{v[0].toUpperCase() + v.slice(1)}</a>)}
          </nav>
          <FilterMenu />
          <Search />
          <Add day={cal.date} />
        </>
      ) : (
        <>
          {(live || goal) && <Saved />}
          <Search />
          {(live || (goal && !goal.deleted)) && <button type="button" className="icon-btn" aria-label={live ? `Delete ${live.kind === "task" ? "Task" : "Event"}` : "Delete Goal"} title="Delete" onClick={remove}><Icon n="trash" /></button>}
          {live?.kind === "task" && <button type="button" className={`btn${live.done ? "" : " main"}`} onClick={() => (store.settle(), toggleDone(live.id))}>{live.done ? "Mark Not Done" : "Mark Done"}</button>}
          {!live && <Add day={lastView.date} />}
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

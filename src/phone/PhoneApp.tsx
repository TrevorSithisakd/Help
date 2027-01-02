import { useEffect, useRef, useState } from "react";
import { Dialog, undo } from "../App";
import { CardMenu } from "../components/CardMenu";
import { DayLoad } from "../components/DayLoad";
import { Avatar, Icon, titleOf } from "../components/bits";
import { Settle } from "../components/Settle";
import { FilterMenu, removeOpen, Saved, searchRows } from "../components/Toolbar";
import { addGoal, toggleDone } from "../data/actions";
import { settings } from "../data/settings";
import { store, useStore } from "../data/store";
import { Carry, Grid } from "../pages/Calendar";
import { GoalPage } from "../pages/GoalPage";
import { GoalsPage } from "../pages/GoalsPage";
import { GpsPage } from "../components/Gps";
import { CheckPage } from "../pages/checkins/CheckPage";
import { ItemPage } from "../pages/ItemPage";
import { Month } from "../pages/Month";
import { SettingsPage } from "../pages/SettingsPage";
import { addDays, addMonths, dayName, dayNum, monthName, today } from "../planner/dates";
import { partsOf } from "../planner/select";
import { back, go, href, parse, setLastView, useHash, visit, type Route, type View } from "../router";
import { setUi, useUi } from "../ui";
import { askToUpdate } from "../update";
import { AddSheet } from "./AddSheet";
import { TodayPage } from "./TodayPage";

/** What the Android side offers (scripts/MainActivity.kt). Missing in a browser. */
const edges = (window as { Phone?: { top(): number; bottom(): number; light(on: boolean): void } }).Phone;

/** Keeps the page clear of the status bar, the bottom bar and the camera. */
function useEdges() {
  const { theme } = settings();
  useEffect(() => {
    if (!edges) return;
    const root = document.documentElement, dark = matchMedia("(prefers-color-scheme: dark)");
    const fit = () => {
      root.style.setProperty("--top", `${edges.top()}px`);
      root.style.setProperty("--bottom", `${edges.bottom()}px`);
      edges.light(theme === "system" ? !dark.matches : theme === "light");
    };
    fit();
    addEventListener("phone-edges", fit);
    dark.addEventListener("change", fit);
    return () => (removeEventListener("phone-edges", fit), dark.removeEventListener("change", fit));
  }, [theme]);
}

function Search({ close }: { close: () => void }) {
  useStore();
  const [q, setQ] = useState("");
  const found = q.trim() ? searchRows(q) : null;
  return (
    <div className="phone-search" role="dialog" aria-modal="true" aria-label="Search">
      <div className="row">
        <label className="search grow"><Icon n="search" size={16} /><input type="search" aria-label="Search" placeholder="Search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && close()} /></label>
        <button type="button" className="plain" onClick={close}>Cancel</button>
      </div>
      <div className="grow" style={{ overflowY: "auto" }}>
        {found?.rows.map((r) => <a key={r.id} className={`menu-item ${r.cls}`} href={r.to} onClick={close}><span className="dot" /><span className="grow"><b style={{ display: "block", fontWeight: 600 }}>{r.name}</b><span className="t-callout dim">{r.sub}</span></span></a>)}
        {found && !found.rows.length && <p className="empty">Nothing matches “{q}”.</p>}
        {found && found.more > 0 && <p className="empty t-callout">Showing 40 of {found.more + 40}. Add a word to narrow it down.</p>}
      </div>
    </div>
  );
}

const VIEWS: [View, string][] = [["day", "Day"], ["week", "3 Days"], ["month", "Month"]];
const Round = ({ n, label, onClick }: { n: string; label: string; onClick: () => void }) => <button type="button" className="round" aria-label={label} title={label} onClick={onClick}><Icon n={n} size={18} /></button>;

function Head({ route, search }: { route: Route; search: () => void }) {
  useStore();
  const { update, updating } = useUi();
  const me = settings(), now = today();
  const upd = update && <button type="button" className="btn update" disabled={updating} onClick={askToUpdate}>{updating ? "Updating…" : "Update"}</button>;
  if (route.page === "today" || route.page === "goals") return (
    <header className="phone-head toolbar">
      <div className="grow">
        <h1 className="t-large">{route.page === "today" ? dayName(now) : "Goals"}</h1>
        {route.page === "today" && <span className="dim head-day"><span>{dayNum(now)} {monthName(now)}</span><DayLoad day={now} /></span>}
        {upd}
      </div>
      {route.page === "goals" && <Round n="plus" label="Add Goal" onClick={() => go({ page: "goal", id: addGoal().id })} />}
      <Round n="search" label="Search" onClick={search} />
      <a className="round" href="#/settings" aria-label="Settings">{me.name.trim() || me.photo ? <Avatar name={me.name} photo={me.photo} /> : <Icon n="gear" size={18} />}</a>
    </header>
  );
  if ("date" in route) {
    const { page, date } = route;
    const step = (by: 1 | -1) => go({ page, date: page === "month" ? addMonths(date, by, 1) : addDays(date, by * (page === "week" ? 3 : 1)) });
    const word = page === "day" ? "Day" : page === "month" ? "Month" : "3 Days";
    return (
      <header className="phone-head toolbar cal-head">
        <div className="row">
          <div className="grow"><h1 className="t-large">{page === "day" ? `${dayName(date).slice(0, 3)} ${dayNum(date)} ${monthName(date).slice(0, 3)}` : monthName(date)}</h1>{upd}</div>
          <FilterMenu />
          <Round n="search" label="Search" onClick={search} />
        </div>
        <div className="row">
          <nav className="segment grow" aria-label="Calendar view">{VIEWS.map(([v, t]) => <a key={v} className="grow" href={href({ page: v, date })} aria-current={page === v ? "page" : undefined}>{t}</a>)}</nav>
          <div className="group steps" role="group" aria-label="Move through time">
            <button type="button" aria-label={`Previous ${word}`} onClick={() => step(-1)}><Icon n="left" /></button>
            <button type="button" onClick={() => go({ page, date: today() })}>Today</button>
            <button type="button" aria-label={`Next ${word}`} onClick={() => step(1)}><Icon n="right" /></button>
          </div>
        </div>
        {page === "day" && <DayLoad day={date} quiet />}
      </header>
    );
  }
  const item = route.page === "item" ? store.items.get(route.id) : null;
  const live = item && !item.deleted ? item : null;
  const goal = route.page === "goal" ? store.goals.get(route.id) : null;
  return (
    <header className="phone-head toolbar">
      <Round n="left" label="Back" onClick={back} />
      {route.page === "check" && !route.kind ? <h1 className="t-large grow">Check-Ins</h1> : <span className="grow">{(live || goal || route.page === "check" || route.page === "gps") && <Saved />}</span>}
      {(live || (goal && !goal.deleted)) && <Round n="trash" label={live ? `Delete ${live.kind === "task" ? "Task" : "Event"}` : "Delete Goal"} onClick={() => removeOpen(route)} />}
      {live?.kind === "task" && <button type="button" className={`btn${live.done ? "" : " main"}`} onClick={() => (store.settle(), toggleDone(live.id))}>{live.done ? "Mark Not Done" : partsOf(live).length ? "Mark Part Done" : "Mark Done"}</button>}
    </header>
  );
}

const TABS: [string, string, string][] = [["today", "Today", "#/today"], ["calendar", "Calendar", ""], ["goal", "Goals", "#/goals"]];

export function PhoneApp() {
  useStore();
  useEdges();
  const route = parse(useHash());
  const ui = useUi();
  const [searching, setSearching] = useState(false);
  const cal = "date" in route ? route : null;
  const calendar = useRef("#/day");
  if (cal) {
    setLastView(cal);
    calendar.current = href(cal);
  }
  const tab = cal ? "calendar" : route.page === "today" ? "today" : route.page === "goals" ? "goal" : null;
  useEffect(() => {
    document.title = route.page === "item" ? titleOf(store.items.get(route.id) ?? { title: "Task", kind: "task" } as never) : "Help";
  });
  const shown = useRef(location.hash);
  useEffect(() => {
    // The page a sheet was opened from is gone after moving on. At the start nothing has moved yet.
    if (shown.current === location.hash) return;
    shown.current = location.hash;
    setSearching(false);
    setUi({ adding: false, given: null });
  }, [location.hash]);
  return (
    <div className="app compact">
      <Head route={route} search={() => setSearching(true)} />
      <div className={`body${tab ? " tabbed" : ""}`}>
        {route.page === "today" && <TodayPage />}
        {cal?.page === "day" && <main className="cal"><Grid days={[cal.date]} single /></main>}
        {cal?.page === "week" && <main className="cal"><Grid days={[0, 1, 2].map((n) => addDays(cal.date, n))} /></main>}
        {cal?.page === "month" && <Month date={cal.date} compact />}
        {route.page === "item" && <ItemPage key={visit} id={route.id} on={route.on} />}
        {route.page === "goal" && <GoalPage key={route.id} id={route.id} />}
        {route.page === "goals" && <GoalsPage />}
        {route.page === "settings" && <SettingsPage part={route.part} />}
        {route.page === "gps" && <GpsPage key={route.id} id={route.id} step={route.step} />}
        {route.page === "check" && <CheckPage key={route.kind} kind={route.kind} step={route.step} />}
      </div>
      {tab && (
        <div className="tabs">
          <nav className="glass" aria-label="Main">{TABS.map(([id, name, to]) => <a key={id} href={to || calendar.current} aria-current={tab === id ? "page" : undefined}><Icon n={id} size={20} /><span className="t-sub">{name}</span></a>)}</nav>
          <button type="button" className="fab" aria-label="Add" onClick={() => setUi({ adding: true })}><Icon n="plus" size={24} /></button>
        </div>
      )}
      {ui.toast && (
        <div role="region" aria-label="Message" className={`toast glass${tab ? " above-tabs" : ""}`} key={`message ${ui.toast.id}`}><span className="grow">{ui.toast.text}</span>{ui.toast.undo && <button type="button" className="btn" onClick={undo}>Undo</button>}
          <button type="button" className="icon-btn" aria-label="Close message" onClick={() => setUi({ toast: null })}><Icon n="x" size={14} /></button></div>
      )}
      <span className="sr" aria-live="polite">{ui.toast?.text}</span>
      {ui.adding && <AddSheet key={ui.given?.title} day={cal?.date ?? today()} />}
      {searching && <Search close={() => setSearching(false)} />}
      <Carry />
      <CardMenu />
      {ui.settling && <Settle />}
      <Dialog />
    </div>
  );
}

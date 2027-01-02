import { useEffect, useRef, useState } from "react";
import { store } from "./data/store";
import { Icon } from "./components/bits";
import { Settle } from "./components/Settle";
import { Sidebar } from "./components/Sidebar";
import { move, Toolbar } from "./components/Toolbar";
import { CardMenu, removeFocused } from "./components/CardMenu";
import { Carry, Day, Grid } from "./pages/Calendar";
import { GoalPage } from "./pages/GoalPage";
import { GoalsPage } from "./pages/GoalsPage";
import { GpsPage } from "./components/Gps";
import { CheckPage } from "./pages/checkins/CheckPage";
import { ItemPage } from "./pages/ItemPage";
import { SettingsPage } from "./pages/SettingsPage";
import { Month } from "./pages/Month";
import { NAMES } from "./planner/checkins";
import { addDays, monthName, today, weekday, weekOf } from "./planner/dates";
import { phone } from "./desktop";
import { PhoneApp } from "./phone/PhoneApp";
import { back, go, parse, setLastView, useHash, visit, type View } from "./router";
import { getUi, setUi, toast, useUi } from "./ui";

/** Room measured in text sizes, so large text counts as a small window. */
function useRoom() {
  const measure = () => innerWidth / parseFloat(getComputedStyle(document.documentElement).fontSize);
  const [w, set] = useState(measure);
  useEffect(() => {
    const f = () => set(measure());
    addEventListener("resize", f);
    const ro = new ResizeObserver(f);
    ro.observe(document.querySelector(".toolbar")!);
    return () => (removeEventListener("resize", f), ro.disconnect());
  }, []);
  return w;
}

export function undo() {
  const what = store.undo();
  toast(what ? `Undid: ${what}` : "Nothing to undo");
}

export function Dialog() {
  const { ask } = useUi();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ask) return;
    const from = document.activeElement as HTMLElement | null;
    box.current?.querySelector("button")?.focus();
    return () => from?.focus?.();
  }, [ask]);
  if (!ask) return null;
  const close = () => setUi({ ask: null });
  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="ask" className="dialog glass"
        onKeyDown={(e) => {
          if (e.key === "Escape") (e.stopPropagation(), close());
          if (e.key !== "Tab") return;
          const all = [...box.current!.querySelectorAll("button")];
          const next = all[(all.indexOf(document.activeElement as HTMLButtonElement) + (e.shiftKey ? -1 : 1) + all.length) % all.length];
          e.preventDefault();
          next.focus();
        }}>
        <h2 id="ask" className="t-title3">{ask.title}</h2>
        {ask.list && ask.list.length > 0 && <ul className="news" tabIndex={0} aria-label="What’s new">{ask.list.map((l, k) => <li key={k}>{l}</li>)}</ul>}
        <p>{ask.text}</p>
        {ask.choices.map((c) => <button key={c.label} type="button" className={`btn${c.danger ? " danger" : ""}`} onClick={c.pick}>{c.label}</button>)}
        <button type="button" className="btn" onClick={close}>Cancel</button>
      </div>
    </div>
  );
}

function DesktopApp() {
  const route = parse(useHash());
  const ui = useUi();
  const room = useRoom();
  const compact = room < 56;
  const over = room < 70;
  const sidebar = ui.sidebar ?? !over;
  const cal = "date" in route ? route : null;
  if (cal) setLastView(cal);

  useEffect(() => void setUi({ sidebar: null }), [over]);
  useEffect(() => {
    const name = cal ? `${monthName(cal.date)} ${cal.date.slice(0, 4)}` : route.page === "item" ? store.items.get(route.id)?.title : route.page === "goal" ? store.goals.get(route.id)?.name : route.page === "settings" ? "Settings" : route.page === "check" ? (route.kind ? NAMES[route.kind] : "Check-Ins") : route.page === "gps" ? "GPS" : "Goals";
    document.title = `${name || "Help"} · Help`;
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el.matches?.("input:not([type=checkbox]), textarea, select") || el.isContentEditable;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === "z" && !typing) return e.preventDefault(), undo();
      if ((e.ctrlKey || e.metaKey) && k === ",") return e.preventDefault(), go({ page: "settings", part: null });
      if ((e.ctrlKey || e.metaKey) && k === "f") return e.preventDefault(), document.getElementById("search")?.focus();
      if (typing || e.ctrlKey || e.metaKey || e.altKey || getUi().ask) return;
      const r = parse(location.hash);
      const at = "date" in r ? r : null;
      if (k === "delete" || k === "backspace") return void (!e.repeat && !getUi().menu && removeFocused() && e.preventDefault());
      if (k === "escape" && !at) back();
      else if (k === "t") go({ page: at?.page ?? "week", date: today() });
      else if (k === "n") (e.preventDefault(), at ? 0 : go({ page: "week", date: today() }), setUi({ sidebar: true, adding: true }));
      else if (at && k === "arrowleft") move(at, -1);
      else if (at && k === "arrowright") move(at, 1);
      else if (at && (k === "d" || k === "w" || k === "m")) go({ page: ({ d: "day", w: "week", m: "month" } as Record<string, View>)[k], date: at.date });
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);

  // A small window or large text shows three days of the week at a time.
  const monday = cal ? weekOf(cal.date) : "";
  const days = cal && Array.from({ length: compact ? 3 : 7 }, (_, k) => addDays(compact ? addDays(monday, Math.min(4, weekday(cal.date))) : monday, k));
  return (
    <div className={`app${compact ? " compact" : ""}`}>
      <Toolbar route={route} sidebar={sidebar} />
      <div className="body" onPointerDown={(e) => over && sidebar && !(e.target as Element).closest(".sidebar") && setUi({ sidebar: false })}>
        {sidebar && <Sidebar route={route} over={over} />}
        {cal?.page === "week" && <main className="cal"><Grid days={days!} /></main>}
        {cal?.page === "day" && <Day date={cal.date} />}
        {cal?.page === "month" && <Month date={cal.date} compact={compact} />}
        {route.page === "item" && <ItemPage key={visit} id={route.id} on={route.on} />}
        {route.page === "goal" && <GoalPage key={route.id} id={route.id} />}
        {route.page === "goals" && <GoalsPage />}
        {route.page === "settings" && <SettingsPage part={route.part} />}
        {route.page === "gps" && <GpsPage key={route.id} id={route.id} step={route.step} />}
        {route.page === "check" && <CheckPage key={route.kind} kind={route.kind} step={route.step} />}
        {ui.toast && (
          <div role="region" aria-label="Message" className="toast glass" key={`message ${ui.toast.id}`}><span>{ui.toast.text}</span>{ui.toast.undo && <button type="button" className="btn" onClick={undo}>Undo</button>}
            <button type="button" className="icon-btn" aria-label="Close message" onClick={() => setUi({ toast: null })}><Icon n="x" size={14} /></button></div>
        )}
      </div>
      <Carry />
      <CardMenu />
      {ui.settling && <Settle />}
      <Dialog />
    </div>
  );
}

export const App = phone ? PhoneApp : DesktopApp;

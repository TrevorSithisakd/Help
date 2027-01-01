import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { addItem, toggleDone } from "../data/actions";
import { useStore } from "../data/store";
import { dayName, dayNum, duration, longDate, nowMins, relativeDay, time, timeRange, today } from "../planner/dates";
import { freeTime, place, type Placed } from "../planner/layout";
import { dayTasks, occurrences, type Occ } from "../planner/select";
import { href, scrolls } from "../router";
import { useUi } from "../ui";
import { Check, Extras, goalClass, goalName, Icon, titleOf } from "../components/bits";
import { minutesAt, SNAP, snap, startDrag, useDrag, whenHeld } from "../components/drag";
import { addAt, DraftName, pressIsFree } from "../components/Draft";
import { QuickAdd, TaskRow } from "../components/TaskRow";

/** One hour is 2.75rem tall, so half an hour is just tall enough to click and to hold a title. */
const HOUR = 2.75;
const HOUR_PX = HOUR * 16;
const TITLE_MINS = 30;
const pct = (m: number) => `${(m / 1440) * 100}%`;

/** What a screen reader hears after the title. The short text on the block itself is hidden from it. */
export const Spoken = ({ o }: { o: Occ }) => (
  <span className="sr">{`, ${longDate(o.day)}, ${o.start === null ? "all day" : timeRange(o.start, o.mins)}, ${goalName(o.item.goal)}${o.item.kind === "task" ? (o.item.done ? ", done" : ", task") : ""}`}</span>
);

/** Width of some title text in rem, measured with the real font. */
const pen = document.createElement("canvas").getContext("2d")!;
const widths = new Map<string, number>();
document.fonts.addEventListener("loadingdone", () => widths.clear());
function width(text: string, wide: boolean) {
  const key = (wide ? "w" : "n") + text;
  let w = widths.get(key);
  if (w === undefined) {
    pen.font = `600 100px "Inter Variable", "Segoe UI", system-ui, sans-serif`;
    if (widths.size > 5000) widths.clear();
    widths.set(key, (w = (pen.measureText(text).width / 100) * (wide ? 0.8125 : 0.75)));
  }
  return w;
}
/** How many lines a title needs in the space it has, which is also in rem. */
function lines(title: string, space: number, wide: boolean) {
  const gap = width(" ", wide);
  let n = 1, used = 0;
  for (const word of title.split(/\s+/)) {
    const w = width(word, wide);
    if (used && used + gap + w > space) (n++, (used = 0));
    used += (used ? gap : 0) + w;
    while (used > space) (n++, (used -= space));
  }
  return n;
}
/** Room for a title inside a block: the column less the block's margins, its padding and its tick circle or bar. */
const titleRoom = (task: boolean, colRem: number, share: number, inset: number) => Math.max(1.5, colRem * share - (inset * 10 + 6) / 16 - 0.75 - (task ? 1.25 : 0.375));

function Block({ p, colRem, wide }: { p: Placed; colRem: number; wide: boolean }) {
  const drag = useDrag();
  const { item: i } = p;
  const task = i.kind === "task";
  const px = (p.clear / 60) * HOUR_PX - 2;
  const roomy = px >= 26;
  const lineH = wide ? 16 : 15;
  const room = Math.max(1, Math.floor((px - (roomy ? 5 : 1)) / lineH));
  const need = Math.min(room, lines(titleOf(i), titleRoom(task, colRem, p.width, p.inset), wide));
  const left = px - (roomy ? 5 : 1) - need * lineH;
  const style: CSSProperties = {
    top: `calc(${pct(p.top)} + 1px)`, height: `calc(${pct(p.height)} - 2px)`,
    left: `calc(${p.left * 100}% + ${2 + p.inset * 10}px)`, width: `calc(${p.width * 100}% - ${5 + p.inset * 10}px)`, zIndex: p.z,
  };
  return (
    <div className={`block ${goalClass(i.goal)}${task ? " task-block" : ""}${i.done ? " is-done" : ""}${roomy ? " roomy" : ""}${drag?.item.id === i.id ? " lifted" : ""}`} style={style} data-block={i.id}
      onPointerDown={(e) => {
        e.stopPropagation();
        startDrag(e, i, p.on, "move", minutesAt(e.currentTarget.parentElement!, e.clientY) - p.start!);
      }}>
      {task && <Check i={i} onToggle={() => toggleDone(i.id)} />}
      <a href={href({ page: "item", id: i.id, on: i.repeat && i.kind === "event" ? p.on : null })} draggable={false} title={titleOf(i)}>
        <span className={`ttl${need === 1 ? " one" : ""}`} style={need > 1 ? { WebkitLineClamp: need } : undefined}>{titleOf(i)}</span>
        <Spoken o={p} />
        {left >= 14 && <span aria-hidden className="t-sub">{wide ? timeRange(p.start!, p.mins) : time(p.start!)}</span>}
        {wide && left >= 28 && <span aria-hidden className="t-sub more"><Extras i={i} /></span>}
        {!wide && left >= 28 && (i.subtasks.length > 0 || i.links.length > 0 || !!i.notes) && <span aria-hidden className="t-sub more"><Extras i={i} goal={false} /></span>}
      </a>
      {!p.continued && p.start! + p.mins <= 1440 && (
        <span className="grip" onPointerDown={(e) => (e.stopPropagation(), startDrag(e, i, p.on, "resize"))} />
      )}
    </div>
  );
}

function Column({ day, occs, wide, colRem }: { day: string; occs: Occ[]; wide: boolean; colRem: number }) {
  const drag = useDrag();
  const [slot, setSlot] = useState<number | null>(null);
  const [make, setMake] = useState<{ a: number; b: number; naming: boolean } | null>(null);
  const isToday = day === today();
  const now = nowMins();
  const drop = drag?.drop?.kind === "time" && drag.drop.day === day ? drag.drop : null;
  const timed = occs.filter((o) => o.start !== null);
  const from = make && Math.min(make.a, make.b), to = make && Math.max(make.a, make.b);

  /** Dragging over empty time draws a new event, and a click adds a task in that half hour. Both then ask for a name. */
  const draw = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as Element).closest(".block")) return;
    const col = e.currentTarget;
    const a = Math.floor(minutesAt(col, e.clientY) / SNAP) * SNAP;
    let b = a;
    const y0 = e.clientY;
    const free = pressIsFree();
    const start = snap(minutesAt(col, y0));
    let held = false;
    whenHeld(e, () => (held = true));
    const move = (ev: PointerEvent) => {
      if (!held || (Math.abs(ev.clientY - y0) < 4 && b === a)) return;
      ev.preventDefault();
      b = Math.max(0, Math.min(1440, snap(minutesAt(col, ev.clientY))));
      setMake({ a: start, b, naming: false });
    };
    const stop = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", stop);
    };
    const up = () => {
      stop();
      if (b === a && free) setSlot(Math.min(1410, Math.max(0, Math.floor(minutesAt(col, y0) / 30) * 30)));
      setMake((m) => (m && m.a !== m.b ? { ...m, naming: true } : null));
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", stop);
  };
  const finish = (title: string | null) => {
    if (make && title !== null) addItem({ kind: "event", title: title.trim(), date: day, start: from!, mins: to! - from! });
    setMake(null);
  };
  return (
    <div className={`col${isToday ? " today" : ""}${wide ? " wide" : ""}`} data-col={day} onPointerDown={draw}>
      {isToday && <div className="nowline" style={{ top: pct(now) }} aria-hidden />}
      {wide && isToday && freeTime(timed, now).map((f) => (
        <div key={f.start} className="free t-callout" style={{ top: pct(f.start), height: pct(f.mins) }}><span>{duration(f.mins)} free</span></div>
      ))}
      {place(timed, wide, TITLE_MINS, (o, inset, share) => {
        const n = Math.min(2, lines(titleOf(o.item), titleRoom(o.item.kind === "task", colRem, share, inset), wide));
        return n === 1 ? TITLE_MINS : ((n * (wide ? 16 : 15) + 8) / HOUR_PX) * 60;
      }).map((p) => <Block key={p.key} p={p} colRem={colRem} wide={wide} />)}
      {drag && drop && (
        <div className={`block ghost roomy ${goalClass(drag.item.goal)}`} style={{ top: pct(drop.start), height: pct(Math.max(drop.mins, SNAP)), left: 2, right: 3 }}>
          <a><span className="ttl one">{titleOf(drag.item)}</span><span className="t-sub">{timeRange(drop.start, drop.mins)}</span></a>
        </div>
      )}
      {slot !== null && (
        <div className="block ghost new-task g-none" style={{ top: pct(slot), height: pct(TITLE_MINS), left: 2, right: 3 }} onPointerDown={(e) => e.stopPropagation()}>
          <DraftName done={(t) => (setSlot(null), t && addAt(day, slot, t))} />
        </div>
      )}
      {make && (
        <div className="block ghost roomy g-none" style={{ top: pct(from!), height: pct(Math.max(to! - from!, SNAP)), left: 2, right: 3, minHeight: "2.5rem", pointerEvents: "auto" }} onPointerDown={(e) => e.stopPropagation()}>
          <a>
            {make.naming ? (
              <input aria-label="Event name" placeholder="New event" autoFocus onBlur={(e) => finish(e.target.value)} onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") (e.stopPropagation(), setMake(null));
              }} />
            ) : <span className="ttl one">New event</span>}
            <span className="t-sub">{timeRange(from!, to! - from!)}</span>
          </a>
        </div>
      )}
    </div>
  );
}

function AllDay({ day, occs }: { day: string; occs: Occ[] }) {
  const drag = useDrag();
  const [adding, setAdding] = useState(false);
  const target = drag?.drop?.kind === "allday" && drag.drop.day === day;
  return (
    <div className={`allday-cell${target ? " target" : ""}`} data-allday={day} onClick={(e) => e.target === e.currentTarget && pressIsFree() && setAdding(true)}>
      {occs.filter((o) => o.start === null).map((o) => (
        <div key={o.key} data-block={o.item.id} className={`chip t-callout ${goalClass(o.item.goal)}${o.item.kind === "task" ? " task-block" : ""}${o.item.done ? " is-done" : ""}${drag?.item.id === o.item.id ? " lifted" : ""}`} onPointerDown={(e) => startDrag(e, o.item, o.on, "move")}>
          {o.item.kind === "task" && <Check i={o.item} onToggle={() => toggleDone(o.item.id)} />}
          <a href={href({ page: "item", id: o.item.id, on: o.item.repeat && o.item.kind === "event" ? o.on : null })} draggable={false}>{titleOf(o.item)}<Spoken o={o} /></a>
        </div>
      ))}
      {adding && <div className="chip new-task"><DraftName done={(t) => (setAdding(false), t && addAt(day, null, t))} /></div>}
    </div>
  );
}

/** Redraws once a minute so the current-time line moves. */
function useMinute() {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((n) => n + 1), 30_000);
    void document.fonts.ready.then(() => set((n) => n + 1));
    return () => clearInterval(t);
  }, []);
}

export function Grid({ days, single }: { days: string[]; single?: boolean }) {
  useStore();
  useMinute();
  const { filter } = useUi();
  const now = today();
  const occs = occurrences(days[0], days.at(-1)!, filter);
  const scroller = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ rem: 60, bar: 0 });
  const key = single ? "day" : "week";
  useLayoutEffect(() => {
    const el = scroller.current!;
    const fs = parseFloat(getComputedStyle(document.documentElement).fontSize);
    el.scrollTop = scrolls.get(key) ?? 5.7 * HOUR * fs;
    const measure = () => setSize({ rem: el.clientWidth / parseFloat(getComputedStyle(document.documentElement).fontSize), bar: el.offsetWidth - el.clientWidth });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [key]);
  // Today gets less extra room in a small window, so the other days can still hold a word.
  const big = size.rem < 60 ? 1.6 : 2.3;
  const weights = days.map((d) => (single ? 1 : d === now && days.length > 3 ? big : 1));
  const cols = `3.125rem ${weights.map((w) => `minmax(0, ${w}fr)`).join(" ")}`;
  const unit = (size.rem - 3.125) / weights.reduce((a, b) => a + b, 0);
  const mins = nowMins();
  const byDay = new Map(days.map((d) => [d, occs.filter((o) => o.day === d)]));
  const showNow = days.includes(now);
  return (
    <div className="cal" ref={root} style={{ "--bar-w": `${size.bar}px` } as CSSProperties}>
      {!single && (
        <div className="cal-row" style={{ gridTemplateColumns: cols }}>
          <span />
          {days.map((d) => (
            <a key={d} className={`day-head${d === now ? " today t-title2" : ""}`} href={href({ page: "day", date: d })} aria-current={d === now ? "date" : undefined}>
              <span className="sr">{longDate(d)}</span><span aria-hidden>              {d === now && weights.includes(big) ? dayName(d) : dayName(d).slice(0, 3)}&ensp;{dayNum(d)}</span>
            </a>
          ))}
        </div>
      )}
      <div className="cal-row allday" style={{ gridTemplateColumns: cols }}>
        <span className="lab t-sub">All day</span>
        {days.map((d) => <AllDay key={d} day={d} occs={byDay.get(d)!} />)}
      </div>
      <div className="hours" ref={scroller} data-hours tabIndex={0} role="region" aria-label={single ? longDate(days[0]) : `Hours, week of ${longDate(days[0])}`} onScroll={(e) => scrolls.set(key, e.currentTarget.scrollTop)}>
        <div className="hours-in" style={{ gridTemplateColumns: cols }}>
          {Array.from({ length: 23 }, (_, h) => (
            <div key={h} className="hour t-sub" style={{ top: pct((h + 1) * 60) }}>
              <span>{showNow && Math.abs((h + 1) * 60 - mins) < 24 ? "" : time((h + 1) * 60)}</span><i />
            </div>
          ))}
          {showNow && <div className="hour now t-sub" style={{ top: pct(mins) }}><span>{time(mins).slice(0, -3)}</span></div>}
          <span />
          {days.map((d, k) => <Column key={d} day={d} occs={byDay.get(d)!} wide={!!single || weights[k] > 1} colRem={unit * weights[k]} />)}
        </div>
      </div>
    </div>
  );
}

export function Day({ date }: { date: string }) {
  useStore();
  const { filter } = useUi();
  const t = dayTasks(date, filter);
  const [allLate, setAllLate] = useState(false);
  const late = allLate ? t.overdue : t.overdue.slice(0, 50);
  const list = useRef<HTMLElement>(null);
  useLayoutEffect(() => void (list.current!.scrollTop = scrolls.get("tasks") ?? 0), []);
  const none = !t.overdue.length && !t.open.length && !t.done.length;
  return (
    <div className="body day-body">
      <main className="cal"><Grid days={[date]} single /></main>
      <aside ref={list} onScroll={(e) => scrolls.set("tasks", e.currentTarget.scrollTop)} className="day-list" aria-label={`Tasks for ${longDate(date)}`}>
        <div style={{ display: "grid", gap: "0.75rem" }}><h2 className="t-title2">Tasks</h2><QuickAdd /></div>
        {t.overdue.length > 0 && (
          <section aria-label="Overdue"><h3 className="late"><span>Overdue</span><span>{t.overdue.length}</span></h3>
            <ul data-list="overdue">{late.map((i) => <TaskRow key={i.id} i={i} late />)}</ul>
            {t.overdue.length > late.length && <button type="button" className="plain" onClick={() => setAllLate(true)}>Show {t.overdue.length - late.length} More</button>}
          </section>
        )}
        {t.open.length > 0 && (
          <section aria-label={relativeDay(date)}><h3><span>{relativeDay(date)}</span><span>{t.open.length}</span></h3>
            <ul data-list="day">{t.open.map((i) => <TaskRow key={i.id} i={i} />)}</ul>
          </section>
        )}
        {t.done.length > 0 && (
          <section aria-label="Done"><h3><span>Done</span><span>{t.done.length}</span></h3>
            <ul data-list="done">{t.done.map((i) => <TaskRow key={i.id} i={i} />)}</ul>
          </section>
        )}
        {none && <p className="dim">Nothing planned for this day. Drag a task from Unscheduled onto a time, or type one above.</p>}
      </aside>
    </div>
  );
}

export function Carry() {
  const drag = useDrag();
  if (!drag || drag.drop?.kind === "time" || drag.mode === "resize") return null;
  return <div className="carry row" style={{ left: drag.x + 12, top: drag.y + 8 }}><Icon n={drag.item.kind === "task" ? "todo" : "note"} />{titleOf(drag.item)}</div>;
}

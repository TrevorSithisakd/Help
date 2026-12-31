import { useLayoutEffect, useRef, useState } from "react";
import { useStore } from "../data/store";
import { addDays, addMonths, DAYS, dayNum, longDate, monthName, monthOf, time, today, weekOf } from "../planner/dates";
import { occurrences, type Occ } from "../planner/select";
import { href } from "../router";
import { useUi } from "../ui";
import { goalClass, goalName, titleOf } from "../components/bits";

const MOST = 12;
/** Shows as many items as fit in full, then says how many more there are. */
function Cell({ d, list, other, compact }: { d: string; list: Occ[]; other: boolean; compact: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(MOST);
  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => {
      const rows = [...el.querySelectorAll<HTMLElement>(".month-item")];
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const floor = el.getBoundingClientRect().bottom - 3;
      const ends = rows.map((r) => ((r.style.display = ""), r)).map((r) => r.getBoundingClientRect().bottom);
      let n = ends.filter((b) => b <= floor).length;
      if (n < list.length) while (n && ends[n - 1] + 2 + rem * 1.25 > floor) n--;
      rows.forEach((r, k) => (r.style.display = k < n ? "" : "none"));
      setFit(n);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  });
  const more = compact ? list.length : list.length - Math.min(fit, list.length);
  const isToday = d === today();
  return (
    <div ref={box} className={`month-day${isToday ? " today" : ""}${other ? " other" : ""}`} data-day={d}>
      <a className="num" href={href({ page: "day", date: d })} aria-label={longDate(d)} aria-current={isToday ? "date" : undefined}>{dayNum(d)}</a>
      {!compact && list.slice(0, MOST).map((o) => (
        <a key={o.key} className={`month-item t-sub ${goalClass(o.item.goal)}${o.item.kind === "task" ? " task-block" : ""}${o.item.done ? " is-done" : ""}`} title={titleOf(o.item)}
          href={href({ page: "item", id: o.item.id, on: o.item.repeat && o.item.kind === "event" ? o.on : null })}
          aria-label={`${titleOf(o.item)}, ${longDate(d)}, ${o.start === null ? "all day" : time(o.start)}, ${goalName(o.item.goal)}${o.item.done ? ", done" : ""}`}>
          {o.item.kind === "task" && <span className="tick" />}
          <span><b>{titleOf(o.item)}</b>{o.start !== null && time(o.start).replace(" ", "")}</span>
        </a>
      ))}
      {more > 0 && <a className="month-more t-sub" href={href({ page: "day", date: d })} aria-label={`${more} more on ${longDate(d)}`}>{compact ? more : `${more} more`}</a>}
    </div>
  );
}

export function Month({ date, compact }: { date: string; compact: boolean }) {
  useStore();
  const { filter } = useUi();
  const first = monthOf(date), start = weekOf(first), last = addDays(addMonths(first, 1), -1);
  const weeks: string[] = [];
  for (let d = start; d <= last; d = addDays(d, 7)) weeks.push(d);
  const occs = Map.groupBy(occurrences(start, addDays(weeks.at(-1)!, 6), filter), (o) => o.day);
  return (
    <main className="month" aria-label={`${monthName(date)} ${date.slice(0, 4)}`}>
      <div className="month-head" aria-hidden>{DAYS.map((d) => <span key={d}>{d.slice(0, compact ? 1 : 3)}</span>)}</div>
      {weeks.map((w) => (
        <div key={w} className="month-week">
          {Array.from({ length: 7 }, (_, k) => addDays(w, k)).map((d) => <Cell key={d} d={d} list={occs.get(d) ?? []} other={d.slice(0, 7) !== date.slice(0, 7)} compact={compact} />)}
        </div>
      ))}
    </main>
  );
}

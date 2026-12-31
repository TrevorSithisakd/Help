import { useLayoutEffect, useRef, useState } from "react";
import { useStore } from "../data/store";
import { addDays, addMonths, DAYS, dayNum, longDate, monthName, monthOf, time, today, weekOf } from "../planner/dates";
import { occurrences } from "../planner/select";
import { href } from "../router";
import { useUi } from "../ui";
import { goalClass, goalName, titleOf } from "../components/bits";

export function Month({ date, compact }: { date: string; compact: boolean }) {
  useStore();
  const { filter } = useUi();
  const first = monthOf(date), start = weekOf(first), last = addDays(addMonths(first, 1), -1);
  const weeks: string[] = [];
  for (let d = start; d <= last; d = addDays(d, 7)) weeks.push(d);
  const occs = Map.groupBy(occurrences(start, addDays(weeks.at(-1)!, 6), filter), (o) => o.day);
  const box = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState(3);
  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      setRows(Math.max(1, Math.floor((el.clientHeight / rem - 2 - weeks.length * 2) / weeks.length / 1.375)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [weeks.length]);
  const now = today();
  return (
    <main className="month" ref={box} aria-label={`${monthName(date)} ${date.slice(0, 4)}`}>
      <div className="month-head" aria-hidden>{DAYS.map((d) => <span key={d}>{d.slice(0, compact ? 1 : 3)}</span>)}</div>
      {weeks.map((w) => (
        <div key={w} className="month-week">
          {Array.from({ length: 7 }, (_, k) => {
            const d = addDays(w, k);
            const list = occs.get(d) ?? [];
            const fit = compact ? 0 : list.length <= rows ? rows : rows - 1;
            const shown = list.slice(0, fit);
            return (
              <div key={d} className={`month-day${d === now ? " today" : ""}${d.slice(0, 7) !== date.slice(0, 7) ? " other" : ""}`} data-day={d}>
                <a className="num" href={href({ page: "day", date: d })} aria-label={longDate(d)} aria-current={d === now ? "date" : undefined}>{dayNum(d)}</a>
                {shown.map((o) => (
                  <a key={o.key} className={`month-item t-sub ${goalClass(o.item.goal)}${o.item.kind === "task" ? " task-block" : ""}${o.item.done ? " is-done" : ""}`} title={titleOf(o.item)}
                    href={href({ page: "item", id: o.item.id, on: o.item.repeat && o.item.kind === "event" ? o.on : null })}
                    aria-label={`${titleOf(o.item)}, ${longDate(d)}, ${o.start === null ? "all day" : time(o.start)}, ${goalName(o.item.goal)}${o.item.done ? ", done" : ""}`}>
                    {o.item.kind === "task" && <span className="tick" />}
                    <b>{titleOf(o.item)}</b>
                    {o.start !== null && <span>{time(o.start).replace(" ", "")}</span>}
                  </a>
                ))}
                {list.length > shown.length && <a className="month-more t-sub" href={href({ page: "day", date: d })} aria-label={`${list.length - shown.length} more on ${longDate(d)}`}>{compact ? list.length : `${list.length - shown.length} more`}</a>}
              </div>
            );
          })}
        </div>
      ))}
    </main>
  );
}

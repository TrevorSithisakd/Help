import { useEffect, useRef, useState } from "react";
import { deleteItem, finishTasks, settleTo, skipTasks } from "../data/actions";
import { store, useStore } from "../data/store";
import type { Item } from "../data/types";
import { phone } from "../desktop";
import { addDays, relativeDay, today } from "../planner/dates";
import { dayTasks } from "../planner/select";
import { setUi } from "../ui";
import { Extras, titleOf } from "./bits";
import { Month } from "./pickers";

const close = () => setUi({ settling: false });
/** After this many new days, the app asks whether the task still matters. */
const OFTEN = 3;
const dayWord = (d: string) => relativeDay(d).replace(/^T/, "t").replace(/^tue/, "Tue").replace(/^thu/, "Thu");
const series = (id: string) => id.replace(/~\d+$/, "");

/** Overdue tasks, with the missed days of one repeating task together. The newest comes first in each group. */
function groups() {
  const day = today(), by = new Map<string, Item[]>();
  for (const i of dayTasks(day).overdue) {
    const key = i.repeat ? series(i.id) : i.id;
    by.set(key, [i, ...(by.get(key) ?? [])]);
  }
  // A repeating task that is there today as well doesn't need a second copy.
  const here = new Set([...store.items.values()].filter((i) => i.repeat && !i.deleted && i.date === day).map((i) => series(i.id)));
  return [...by].map(([key, all]) => ({ key, all, here: here.has(key) }));
}

/** Goes through what is overdue. Closing it changes nothing. */
export function Settle() {
  useStore();
  const [picking, setPicking] = useState<string | null>(null);
  const [last, setLast] = useState<string | null>(null);
  const [shown, setShown] = useState(20);
  const box = useRef<HTMLDivElement>(null);
  const list = groups(), left = list.reduce((n, g) => n + g.all.length, 0);
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    box.current?.focus();
    addEventListener("hashchange", close);
    return () => (removeEventListener("hashchange", close), from?.focus?.());
  }, []);
  // Another device may have dealt with all of it.
  useEffect(() => void (!left && !last && close()), [left, last]);
  // The button that was pressed is gone with its row.
  useEffect(() => void (document.activeElement === document.body && box.current?.focus()), [left, picking]);

  const act = (what: string, run: () => void) => () => (setPicking(null), run(), setLast(what));
  const undo = () => (store.undo(), setLast(null));
  return (
    <div className={`scrim${phone ? " sheet-scrim" : ""}`} onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="settle" className={`settle glass ${phone ? "sheet" : "dialog"}`}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") return picking ? setPicking(null) : close();
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") return e.preventDefault(), last ? undo() : undefined;
          if (e.key !== "Tab") return;
          const all = [...box.current!.querySelectorAll<HTMLElement>("button:not(:disabled):not([tabindex='-1'])")];
          const at = all.indexOf(document.activeElement as HTMLElement);
          if (e.shiftKey ? at <= 0 : at === all.length - 1) (e.preventDefault(), all.at(e.shiftKey ? -1 : 0)!.focus());
        }}>
        <div>
          <h2 id="settle" className="t-title3">{left ? `${left} overdue ${left === 1 ? "task" : "tasks"}` : "Nothing is overdue"}</h2>
          {left > 0 && <p className="dim">Choose what happens to each one. Anything you leave stays as it is.</p>}
        </div>
        {left > 0 && (
          <ul>
            {list.slice(0, shown).map(({ key, all, here }) => {
              const i = all[0], ids = all.map((o) => o.id), name = `“${titleOf(i)}”`, many = all.length > 1;
              const often = (i.moved ?? 0) >= OFTEN;
              return (
                <li key={key} data-settle={i.id} aria-label={titleOf(i)}>
                  <div className="what">
                    <b>{titleOf(i)}</b>
                    <span className="meta t-sub"><span className="from">{many ? `Missed ${all.length} times` : relativeDay(i.end ?? i.date!)}</span><Extras i={i} /></span>
                    {often && <p className="t-callout">You’ve moved this {i.moved} times. Does it still matter?</p>}
                  </div>
                  <div className="acts">
                    <button type="button" className="btn" onClick={act(`${name} is done`, () => finishTasks(ids))}>{many ? "All Done" : "Done"}</button>
                    {!here && <button type="button" className="btn" onClick={act(`${name} moved to today`, () => settleTo(ids, today()))}>Today</button>}
                    {!many && <button type="button" className="btn" aria-expanded={picking === key} onClick={() => setPicking(picking === key ? null : key)}>Pick a Day</button>}
                    {i.repeat ? <button type="button" className="btn" onClick={act(`${name} skipped`, () => skipTasks(ids))}>{many ? "Skip All" : "Skip"}</button>
                      : <button type="button" className="btn" onClick={act(`${name} moved to Unscheduled`, () => settleTo(ids, null))}>Unscheduled</button>}
                    {often && <button type="button" className="btn danger" onClick={act(`${name} deleted`, () => deleteItem(i.id, null, "one"))}>Delete</button>}
                  </div>
                  {picking === key && <div className="day" ref={(el) => el?.scrollIntoView({ block: "nearest" })}><Month value={addDays(today(), 1)} min={today()} enter pick={(d) => act(`${name} moved to ${dayWord(d)}`, () => settleTo(ids, d))()} /></div>}
                </li>
              );
            })}
          </ul>
        )}
        {list.length > shown && <button type="button" className="plain" onClick={() => setShown(1e9)}>Show {list.length - shown} More</button>}
        <div className="row foot">
          <span className="grow t-callout" role="status">{last}</span>
          {last && <button type="button" className="btn" onClick={undo}>Undo</button>}
          <button type="button" className={`btn${left ? "" : " main"}`} onClick={close}>Close</button>
        </div>
      </div>
    </div>
  );
}

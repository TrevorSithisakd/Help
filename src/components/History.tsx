import { useState } from "react";
import { toggleDone } from "../data/actions";
import type { Item } from "../data/types";
import { addDays, longDate, shortDate, today, weekOf } from "../planner/dates";
import { inWords, lastTimes, repeating, timesOf, type Time } from "../planner/history";
import { href } from "../router";
import { goalClass, goalName, Icon, titleOf } from "./bits";

const WEEKS = 5;
const WORD = { done: "done", missed: "missed", skipped: "skipped", open: "still to do" };

/** The days of a repeating task that were done and missed, a month at a time. Pressing a day ticks it after all. */
export function History({ i }: { i: Item }) {
  const all = timesOf(i.id), last = lastTimes(all, 12), now = today();
  const [back, setBack] = useState(0);
  if (!all.length) return null;
  // Five weeks at a time, so that the start of a month doesn't look empty. A day with two copies shows the one that counts.
  const on = new Map(all.toSorted((a, b) => Number(b.state === "skipped") - Number(a.state === "skipped")).map((t) => [t.date, t])), from = addDays(weekOf(now), -7 * (WEEKS * (back + 1) - 1)), to = addDays(from, 7 * WEEKS - 1);
  const days = Array.from({ length: 7 * WEEKS }, (_, k) => addDays(from, k)), short = (d: string) => shortDate(d).slice(4);
  return (
    <section aria-label="History" className={goalClass(i.goal)}>
      <div className="sect-head"><h2 className="t-title3">History</h2>{last.length > 0 && <span className="t-callout dim">{inWords(last)}</span>}</div>
      <div className="past">
        <div className="row"><b className="grow">{short(from)} to {back ? short(to) : "now"}</b>
          <button type="button" className="icon-btn" aria-label="Earlier weeks" disabled={all[0].date >= from} onClick={() => setBack(back + 1)}><Icon n="left" /></button>
          <button type="button" className="icon-btn" aria-label="Later weeks" disabled={!back} onClick={() => setBack(back - 1)}><Icon n="right" /></button></div>
        <div className="past-days">
          {"MTWTFSS".split("").map((d, k) => <span key={k} className="t-sub dim" aria-hidden>{d}</span>)}
          {days.map((d) => {
            const t = on.get(d), n = Number(d.slice(8));
            return t && t.state !== "skipped"
              ? <button key={d} type="button" className={`day-${t.state}`} aria-pressed={t.state === "done"} aria-label={`${longDate(d)}, ${WORD[t.state]}`} onClick={() => toggleDone(t.id)}>{n}</button>
              : <span key={d} className={t ? "day-skipped" : "day-none"}>{n}</span>;
          })}
        </div>
        <p className="t-sub dim past-key"><i className="day-done" />Done<i className="day-missed" />Missed</p>
      </div>
    </section>
  );
}

export const Dots = ({ t }: { t: Time[] }) => <span className="dots" aria-hidden>{t.map((x) => <i key={x.id} className={`day-${x.state}`} />)}</span>;

/** Every task that repeats, with how its last times went. */
export function Habits() {
  const list = repeating().map((i) => ({ i, t: lastTimes(timesOf(i.id), 7) })).filter((x) => x.t.length);
  if (!list.length) return null;
  return (
    <section aria-label="Repeating Tasks">
      <div className="sect-head"><h2 className="t-title3">Repeating Tasks</h2></div>
      <ul>{list.map(({ i, t }) => (
        <li key={i.id}><a className={`habit ${goalClass(i.goal)}`} href={href({ page: "item", id: i.id, on: null })}>
          <span className="grow"><b>{titleOf(i)}</b><span className="t-callout dim sub">{goalName(i.goal)}</span></span>
          <span className="tally"><Dots t={t} /><span className="t-callout dim">{inWords(t)}</span></span>
        </a></li>))}</ul>
    </section>
  );
}

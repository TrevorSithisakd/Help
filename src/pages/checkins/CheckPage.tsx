import { activeGoals } from "../../data/actions";
import { settings } from "../../data/settings";
import { useStore } from "../../data/store";
import type { Kind } from "../../data/types";
import { goalName, Icon } from "../../components/bits";
import { Habits } from "../../components/History";
import { WinList } from "../../components/Wins";
import { phone } from "../../desktop";
import { answersTo, checkDay, dueNow, isDone, lastDone, lightOf, LIGHTS, NAMES, nextDate, resetDate, said, TAKES, weekToClose, wins } from "../../planner/checkins";
import { addDays, DAYS, shortDate, time } from "../../planner/dates";
import { href } from "../../router";
import { DayCheck } from "./Day";
import { LifeCheck, QuarterCheck } from "./Long";
import { WeekCheck } from "./Week";

const WHAT: Record<Kind, string> = {
  day: "Did today’s move happen, what went well, and tomorrow’s one thing.",
  week: "How each goal is going, and its next move in the calendar.",
  quarter: "Which goals got there, and up to three for the next 90 days.",
  life: "Where you’re heading. It gives every goal its why.",
};
/** When one comes up, in a few words. */
function when(k: Kind) {
  const s = settings(), last = lastDone(k);
  if (k === "day") return isDone("day", checkDay()) ? "Done for today" : s.daily ? `Every evening at ${time(s.evening)}` : "Whenever you like";
  if (k === "week") {
    const w = weekToClose();
    return isDone("week", w) ? `Done. Next on ${shortDate(resetDate(addDays(w, 7)))}` : s.weekly ? `Every ${DAYS[s.resetDay]} at ${time(s.resetAt)}` : "Whenever you like";
  }
  const next = nextDate(k);
  return last ? `Done on ${shortDate(last)}. Next on ${shortDate(next!)} ${next!.slice(0, 4)}` : k === "quarter" ? "Every 90 days. Not done yet" : "Once a year. Not done yet";
}

/** The check-ins, when each one is due, and what they have brought so far. */
function List() {
  useStore();
  const due = dueNow(), won = wins(), weeks = answersTo("week", "done");
  const lights = (w: string) => answersTo("week", "light", w).map((a) => `${goalName(a.goal)}: ${LIGHTS.find(([k]) => k === lightOf(w, a.key!))?.[2].toLowerCase() ?? ""}`).join(" · ");
  return (
    <main className="page"><article>
      {!phone && <h1 className="t-large">Check-Ins</h1>}
      <ul>
        {(["day", "week", "quarter", "life"] as const).map((k) => (
          <li key={k}><a className={`check-row${due === k ? " is-due" : ""}`} href={href({ page: "check", kind: k, step: 1 })}>
            <span className="grow"><b>{NAMES[k]}</b><span className="sub">{WHAT[k]}</span><span className="sub t-callout dim">{TAKES[k]}. {when(k)}</span></span><Icon n="right" />
          </a></li>))}
      </ul>
      {!activeGoals().length && <p className="dim">Check-ins work on your goals. <a className="inline" href="#/goals">Add one first</a>, or start with the Life Compass.</p>}
      <Habits />
      {won.length > 0 && <section aria-label="Wins"><div className="sect-head"><h2 className="t-title3">Wins</h2><span className="t-callout dim">{won.length}</span></div><WinList list={won} goals /></section>}
      {weeks.length > 0 && <section aria-label="Weeks"><div className="sect-head"><h2 className="t-title3">Weeks</h2></div>
        <ul>{weeks.slice(0, 12).map((w) => <li key={w.id} className="line past-week"><span className="grow"><b>Week of {shortDate(w.date).slice(4)}</b>{lights(w.date) && <span className="sub t-callout dim">{lights(w.date)}</span>}{said("week", w.date, "worked") && <span className="sub">{said("week", w.date, "worked")}</span>}</span></li>)}</ul></section>}
      <p className="t-callout dim">Times are in <a className="inline" href="#/settings/planning">Settings</a>.</p>
    </article></main>
  );
}
export const CheckPage = ({ kind, step }: { kind: Kind | null; step: number }) =>
  kind === "day" ? <DayCheck /> : kind === "week" ? <WeekCheck step={step} /> : kind === "quarter" ? <QuarterCheck step={step} /> : kind === "life" ? <LifeCheck step={step} /> : <List />;

/** The check-in that is due, where the day starts. */
export function DueCard() {
  const k = dueNow();
  return k && <a className="due" href={href({ page: "check", kind: k, step: 1 })}><Icon n="check-in" size={18} /><span className="grow"><b>{NAMES[k]}</b><span className="t-callout sub">{k === "day" ? "Close today and pick tomorrow’s one thing" : k === "week" ? "See how each goal went and book the next move" : k === "quarter" ? "90 days have passed" : "A year has passed"}</span></span><Icon n="right" /></a>;
}

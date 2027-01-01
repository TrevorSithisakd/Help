import { store } from "../data/store";
import type { Goal } from "../data/types";
import { addDays, daysBetween, today, weekOf } from "./dates";
import { nextDate } from "./repeat";
import { occurrences } from "./select";

export const left = (d: string) => {
  const n = daysBetween(today(), d);
  return n < 0 ? "Date has passed" : n === 0 ? "Due today" : n < 14 ? `${n} ${n === 1 ? "day" : "days"} left` : `${Math.floor(n / 7)} weeks left`;
};
/** With nothing wrong, the time left is only worth saying near the end. */
const SOON = 30;

/** A goal is behind when a milestone from an earlier week isn't done. */
export const isBehind = (g: Goal) => g.milestones.some((m) => !m.done && m.week && m.week < weekOf(today()));
/** Whether this week holds anything for the goal. Days already gone by count, and so does a repeating task that hasn't come up yet. */
function planned(id: string) {
  const mon = weekOf(today()), sun = addDays(mon, 6);
  if (occurrences(mon, sun).some((o) => o.item.goal === id)) return true;
  for (const i of store.items.values())
    if (i.goal === id && i.kind === "task" && i.repeat && !i.next && i.date && !(i.deleted && !i.skip.length) && nextDate(i.date, i.repeat) <= sun) return true;
  return false;
}

/** What an active goal needs the person to notice, in a few words. Nothing when all is well. */
export function goalSignal(g: Goal): { word: string | null; bad: boolean; left: string | null } {
  const n = g.due ? daysBetween(today(), g.due) : null;
  const word = isBehind(g) ? "Behind" : planned(g.id) ? null : "Nothing planned";
  return { word, bad: word === "Behind" || (n !== null && n < 0), left: n !== null && (word || n <= SOON) ? left(g.due!) : null };
}

import type { Importance, Item } from "../data/types";
import { duration } from "./dates";

export const DAY = 1440;
export const IMPORTANCE: [Importance, string][] = [["low", "Low"], ["normal", "Normal"], ["high", "High"]];
/** Minutes before the start. The person can change these in Settings. */
export const USUAL: Record<Importance, number[]> = { low: [], normal: [10], high: [DAY, 60, 10] };
export const TIMES = [0, 5, 10, 15, 30, 60, 120, DAY, 2 * DAY, 7 * DAY];

export const usualFor = (i: Pick<Item, "importance">, own: Partial<Record<Importance, number[]>> | null) => own?.[i.importance ?? "normal"] ?? USUAL[i.importance ?? "normal"];

const length = (m: number) => (m % (7 * DAY) === 0 ? (m === 7 * DAY ? "1 week" : `${m / 7 / DAY} weeks`) : m % DAY === 0 ? (m === DAY ? "1 day" : `${m / DAY} days`) : duration(m));
export const alertText = (m: number) => (m === 0 ? "At the start" : `${length(m)} before`);
/** "1 day, 1 hr and 10 min before" */
export function alertsText(list: number[]) {
  const all = list.filter((m) => m > 0).sort((a, b) => b - a).map(length), last = all.pop();
  const before = last && `${all.length ? `${all.join(", ")} and ${last}` : last} before`;
  return !list.length ? "None" : !before ? "At the start" : list.includes(0) ? `${before}, and at the start` : before;
}

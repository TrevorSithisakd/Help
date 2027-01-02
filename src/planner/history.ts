import { store } from "../data/store";
import type { Item } from "../data/types";
import { today } from "./dates";

/** Every copy of a repeating task shares the name of the first one. */
export const seriesOf = (id: string) => id.replace(/~\d+$/, "");
export type Time = { id: string; date: string; /** Open still has time: today's, or one that was moved */ state: "done" | "missed" | "skipped" | "open" };

/** Each time a repeating task came up so far, oldest first. */
export function timesOf(id: string, day = today()): Time[] {
  const root = seriesOf(id), out: Time[] = [];
  for (const i of store.items.values()) {
    if (i.kind !== "task" || !i.date || i.date > day || seriesOf(i.id) !== root) continue;
    if (i.deleted && !i.skip.length) continue;
    // Given another day, what happens there counts. Taken out before its day had passed, nothing does.
    const moved = i.deleted ? store.items.get(`${i.id}-moved`) : undefined, t = moved && !moved.deleted ? moved : i;
    const state = t.deleted && t.skip.length < 2 ? "skipped" : t.done ? "done" : !t.date || t.date >= day ? "open" : "missed";
    out.push({ id: t.id, date: i.date, state });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
/** The last times that count: neither skipped nor still open. */
export const lastTimes = (t: Time[], n: number) => t.filter((x) => x.state === "done" || x.state === "missed").slice(-n);
export const inWords = (t: Time[]) => `${t.filter((x) => x.state === "done").length} of the last ${t.length}`;

/** The newest copy of every task that still repeats. */
export const repeating = (): Item[] => [...store.items.values()].filter((i) => i.kind === "task" && i.repeat && !i.next && !i.deleted);

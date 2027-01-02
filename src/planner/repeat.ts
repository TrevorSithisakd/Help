import type { Item, Repeat } from "../data/types";
import { addDays, addMonths, daysBetween } from "./dates";

const step = (r: Repeat) => (r.freq === "week" ? 7 : 1) * r.every;
const months = (r: Repeat) => (r.freq === "year" ? 12 : 1) * r.every;

export const nextDate = (d: string, r: Repeat) =>
  r.freq === "day" || r.freq === "week" ? addDays(d, step(r)) : addMonths(d, months(r), r.day ?? Number(d.slice(8)));

/** The days a series starting on `first` falls on between `from` and `to`. */
export function datesBetween(first: string, r: Repeat, from: string, to: string, until: string | null, skip: string[]) {
  const last = until && until < to ? until : to;
  const out: string[] = [];
  const day = r.day ?? Number(first.slice(8));
  const byDays = r.freq === "day" || r.freq === "week";
  let n = byDays
    ? Math.max(0, Math.ceil(daysBetween(first, from) / step(r)))
    : Math.max(0, Math.floor(daysBetween(first, from) / (31 * months(r))));
  for (; ; n++) {
    const d = byDays ? addDays(first, n * step(r)) : addMonths(first, n * months(r), day);
    if (d > last) return out;
    if (d >= from && d >= first && !skip.includes(d)) out.push(d);
  }
}

/** Repeating tasks are made on their day. These are the ones still to come, by day, so they can be announced ahead. */
export function comingTasks(all: Iterable<Item>, from: string, to: string) {
  const out: { item: Item; on: string }[] = [];
  for (const i of all) {
    if (i.kind !== "task" || !i.repeat || i.next || !i.date || (i.deleted && !i.skip.length)) continue;
    for (let d = nextDate(i.date, i.repeat); d <= to; d = nextDate(d, i.repeat)) if (d >= from) out.push({ item: i, on: d });
  }
  return out;
}

const REPEATS: [string, string][] = [["", "Never"], ["day1", "Every day"], ["day2", "Every other day"], ["week1", "Every week"], ["week2", "Every 2 weeks"], ["month1", "Every month"], ["year1", "Every year"]];

/** What the Repeat list shows as chosen: "day2" for every other day. */
export const repeatKey = (r: Repeat | null) => (r ? `${r.freq}${r.every}` : "");
/** What the Repeat list offers, and the present one if it was typed and isn't among them, such as every 3 days. */
export const repeatOptions = (r: Repeat | null): [string, string][] =>
  !r || REPEATS.some(([k]) => k === repeatKey(r)) ? REPEATS : [...REPEATS, [repeatKey(r), `Every ${r.every} ${r.freq}s`]];

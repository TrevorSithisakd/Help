import type { Repeat } from "../data/types";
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

export const repeatLabel = (r: Repeat | null) =>
  !r ? "Never" : r.every === 1 ? { day: "Every day", week: "Every week", month: "Every month", year: "Every year" }[r.freq] : `Every ${r.every} ${r.freq}s`;

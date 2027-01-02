import { store } from "../data/store";
import type { Energy, Item } from "../data/types";
import { addDays, daysBetween, today } from "./dates";
import { datesBetween } from "./repeat";

/** One appearance of an item on one day. */
export type Occ = { key: string; item: Item; /** Day this copy starts on */ on: string; day: string; start: number | null; mins: number; continued: boolean };

export type Filter = { goals: string[]; energy: Energy[]; length: Length[] };
export type Length = "15" | "30" | "60" | "more";
export const LENGTHS: [Length, string][] = [["15", "Up to 15 min"], ["30", "16 to 30 min"], ["60", "31 to 60 min"], ["more", "Over 1 hr"]];
export const NO_FILTER: Filter = { goals: [], energy: [], length: [] };
export const NO_GOAL = "none";
const lengthOf = (m: number): Length => (m <= 15 ? "15" : m <= 30 ? "30" : m <= 60 ? "60" : "more");
export const filterOn = (f: Filter) => f.goals.length + f.energy.length + f.length.length;
export const passes = (i: Item, f: Filter) =>
  (!f.goals.length || f.goals.includes(i.goal ?? NO_GOAL)) &&
  (!f.energy.length || (!!i.energy && f.energy.includes(i.energy))) &&
  (!f.length.length || f.length.includes(lengthOf(i.mins)));

type Index = { version: number; byDay: Map<string, Item[]>; repeating: Item[]; long: Item[]; loose: Item[]; open: Item[]; parts: Map<string, Item[]> };
let index: Index | null = null;
/** Sorted once per change, so drawing a week never walks every task. */
function getIndex(): Index {
  if (index?.version === store.version) return index;
  const x: Index = { version: store.version, byDay: new Map(), repeating: [], long: [], loose: [], open: [], parts: new Map() };
  for (const i of store.items.values()) {
    if (i.deleted) continue;
    if (i.part) (x.parts.get(i.part) ?? x.parts.set(i.part, []).get(i.part)!).push(i);
    if (!i.date) {
      if (!i.done) x.loose.push(i);
    } else if (i.kind === "event" && i.repeat) x.repeating.push(i);
    else if ((i.end && i.end > i.date) || (i.start !== null && i.start + i.mins > 1440)) x.long.push(i);
    else (x.byDay.get(i.date) ?? x.byDay.set(i.date, []).get(i.date)!).push(i);
    if (i.kind === "task" && !i.done && i.date) x.open.push(i);
  }
  x.loose.sort(byRank);
  for (const list of x.parts.values()) list.sort((a, b) => (a.date ?? "9").localeCompare(b.date ?? "9") || (a.start ?? 1440) - (b.start ?? 1440) || byRank(a, b));
  return (index = x);
}
const byRank = (a: Item, b: Item) => a.rank - b.rank || (a.id < b.id ? -1 : 1);

/** Every part of a split task in the order they come, or nothing for a task that is whole. */
export const partsOf = (i: Item) => {
  const all = (i.part && getIndex().parts.get(i.part)) || [];
  return all.length > 1 ? all : [];
};
/** "Part 2 of 3", or nothing. */
export const partName = (i: Item) => {
  const all = partsOf(i), at = all.findIndex((p) => p.id === i.id);
  return at < 0 ? null : `Part ${at + 1} of ${all.length}`;
};
/** The record that holds the notes, subtasks and links of a task: the first part's for a split one, its own otherwise. */
export const bodyOf = (i: Item) => {
  const first = i.part && store.items.get(i.part);
  return first && !first.deleted ? first : i;
};

/** Every day an item starting on `on` covers, clipped to the range. */
function spread(i: Item, on: string, from: string, to: string, out: Occ[]) {
  if (i.start === null) {
    const n = i.end && i.date ? Math.max(0, daysBetween(i.date, i.end)) : 0;
    for (let k = 0; k <= n; k++) {
      const day = addDays(on, k);
      if (day >= from && day <= to) out.push({ key: `${i.id}@${day}`, item: i, on, day, start: null, mins: 0, continued: k > 0 });
    }
    return;
  }
  let start = i.start, left = i.mins, day = on;
  while (left > 0) {
    const mins = Math.min(left, 1440 - start);
    if (day >= from && day <= to) out.push({ key: `${i.id}@${day}`, item: i, on, day, start, mins, continued: day !== on });
    left -= mins;
    start = 0;
    day = addDays(day, 1);
  }
}

export function occurrences(from: string, to: string, f: Filter = NO_FILTER): Occ[] {
  const x = getIndex();
  const out: Occ[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) for (const i of x.byDay.get(d) ?? []) spread(i, d, from, to, out);
  for (const i of x.long) spread(i, i.date!, from, to, out);
  for (const i of x.repeating) {
    const span = (i.end ? daysBetween(i.date!, i.end) : 0) + Math.floor(((i.start ?? 0) + i.mins) / 1441);
    for (const d of datesBetween(i.date!, i.repeat!, addDays(from, -span), to, i.until, i.skip)) spread(i, d, from, to, out);
  }
  const shown = filterOn(f) ? out.filter((o) => passes(o.item, f)) : out;
  return shown.sort((a, b) => (a.start ?? -1) - (b.start ?? -1) || b.mins - a.mins || byRank(a.item, b.item));
}

export const unscheduled = (f: Filter = NO_FILTER) => getIndex().loose.filter((i) => passes(i, f));

/** The minutes a day holds: every task and timed event, done or not. An all-day event has no length, and a task over several days counts on its first. */
export const dayLoad = (day: string) => occurrences(day, day).reduce((n, o) => n + (o.start !== null ? o.mins : o.item.kind === "task" && !o.continued ? o.item.mins : 0), 0);

/** The Day view's lists. Overdue work shows on today only. */
export function dayTasks(day: string, f: Filter = NO_FILTER) {
  const mine = occurrences(day, day, f).filter((o) => o.item.kind === "task" && !o.continued).map((o) => o.item);
  const lastDay = (i: Item) => i.end ?? i.date!;
  const overdue = day === today() ? getIndex().open.filter((i) => lastDay(i) < day && passes(i, f)).sort((a, b) => (a.date! < b.date! ? -1 : a.date! > b.date! ? 1 : byRank(a, b))) : [];
  return { overdue, open: mine.filter((i) => !i.done).sort(byRank), done: mine.filter((i) => i.done).sort(byRank) };
}

const strip = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ");
const text = new WeakMap<Item, string>();
const words = (i: Item) => {
  let t = text.get(i);
  if (!t) text.set(i, (t = [i.title, strip(i.notes), i.doneWhen, ...i.subtasks.map((s) => s.title), ...i.links.map((l) => l.title + " " + l.url)].join(" ").toLowerCase()));
  return t;
};
export function search(q: string) {
  const parts = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!parts.length) return { goals: [], items: [] };
  const goals = [...store.goals.values()].filter((g) => !g.deleted && parts.every((p) => `${g.name} ${g.measure} ${g.why} ${g.hurdle ?? ""} ${g.plan ?? ""} ${g.keep ?? ""} ${g.small ?? ""} ${g.checker ?? ""}`.toLowerCase().includes(p)));
  const hit = new Set(goals.map((g) => g.id));
  const items: Item[] = [];
  const viaGoal: Item[] = [];
  for (const i of store.items.values()) {
    if (i.deleted) continue;
    if (parts.every((p) => words(i).includes(p))) items.push(i);
    else if (i.goal && hit.has(i.goal)) viaGoal.push(i);
  }
  const title = (i: Item) => (parts.every((p) => i.title.toLowerCase().includes(p)) ? 0 : 1);
  items.sort((a, b) => title(a) - title(b) || Number(a.done) - Number(b.done) || (b.date ?? "").localeCompare(a.date ?? ""));
  return { goals, items: [...items, ...viaGoal] };
}

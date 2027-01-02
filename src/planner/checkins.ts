import { activeGoals, edit, settleTo } from "../data/actions";
import { settings } from "../data/settings";
import { store, type Edit } from "../data/store";
import type { Answer, Item, Kind } from "../data/types";
import { addDays, nowMins, today, weekday, weekOf } from "./dates";
import { occurrences } from "./select";

/** Before 4 am it is still last night, for someone staying up late. */
const MORNING = 240, LATE = 1440;
export const NAMES: Record<Kind, string> = { day: "Daily Check-In", week: "Weekly Reset", quarter: "Quarterly Quests", life: "Life Compass" };
export const TAKES: Record<Kind, string> = { day: "2 minutes", week: "10 minutes", quarter: "30 minutes", life: "2 hours the first time, then 30 minutes" };
const QUARTER = 90, YEAR = 365;

const idOf = (kind: Kind, date: string, q: string, key?: string | null) => [kind, date, q, ...(key ? [key] : [])].join("/");
export function answer(kind: Kind, date: string, q: string, key?: string | null): Answer | null {
  const a = store.answers.get(idOf(kind, date, q, key));
  return a && !a.deleted ? a : null;
}
export const said = (kind: Kind, date: string, q: string, key?: string | null) => answer(kind, date, q, key)?.text ?? "";
/** The edit that saves an answer. An empty one is kept too, so that clearing it reaches the other devices. */
export const sayEdit = (kind: Kind, date: string, q: string, text: string, { key = null, goal = null }: { key?: string | null; goal?: string | null } = {}): Edit => ({
  tbl: "answers", id: idOf(kind, date, q, key), set: { kind, date, q, key, goal, text, deleted: false },
});
export function say(kind: Kind, date: string, q: string, text: string, about: { key?: string | null; goal?: string | null } = {}) {
  const e = sayEdit(kind, date, q, text, about);
  if (text || store.answers.has(e.id)) store.save([e], { undo: "Answered", merge: e.id });
}
/** Every answer to one question, newest first. */
export const answersTo = (kind: Kind, q: string, date?: string) =>
  [...store.answers.values()].filter((a) => a.kind === kind && a.q === q && !a.deleted && a.text && (date === undefined || a.date === date)).sort((a, b) => (a.date === b.date ? (a.id < b.id ? -1 : 1) : a.date < b.date ? 1 : -1));

/** The day a Daily Check-In is about. */
export const checkDay = () => (nowMins() < MORNING ? addDays(today(), -1) : today());
/** The Monday of the week a Weekly Reset closes: this one from Thursday on, and before that the one that just ended. */
export const weekToClose = (day = checkDay()) => (weekday(day) >= 3 ? weekOf(day) : addDays(weekOf(day), -7));
/** The quarter's check-in that is under way or was just finished. Otherwise a new one that starts today. */
export function quarterNow() {
  const latest = [...store.answers.values()].filter((a) => a.kind === "quarter" && !a.deleted).reduce((d, a) => (a.date > d ? a.date : d), "");
  return latest && latest >= addDays(today(), -30) ? latest : today();
}
/** The day a check-in was last finished, or nothing. */
export const lastDone = (kind: Kind) => answersTo(kind, "done").reduce<string | null>((d, a) => (!d || a.text > d ? a.text : d), null);
export const isDone = (kind: Kind, date: string) => !!answer(kind, date, "done");
export const dateOf = (kind: Kind) => (kind === "day" ? checkDay() : kind === "week" ? weekToClose() : kind === "quarter" ? quarterNow() : "");
/** Not a change the person would expect Ctrl+Z to take back. */
export const finish = (kind: Kind, date: string) => void (!isDone(kind, date) && store.save([sayEdit(kind, date, "done", kind === "day" ? date : today())], { undo: false }));

/** When the check-in of a week is due. */
export const resetDate = (week: string) => addDays(week, settings().resetDay + (settings().resetDay >= 3 ? 0 : 7));
export const nextDate = (kind: "quarter" | "life") => {
  const last = lastDone(kind);
  return last && addDays(last, kind === "quarter" ? QUARTER : YEAR);
};
/** The minutes after midnight of the day it belongs to. Later than midnight counts on from there. */
export const eveningMins = () => settings().evening + (settings().evening < MORNING ? LATE : 0);

/** The check-in to show now, if any. Without an active goal there is nothing to check. */
export function dueNow(): Kind | null {
  const s = settings(), now = nowMins() + (nowMins() < MORNING ? LATE : 0), day = checkDay();
  if (!activeGoals().length) return null;
  const week = weekToClose(), on = resetDate(week);
  // A Weekly Reset that was missed still shows the day after. Later it is only on the Check-Ins page.
  if (s.weekly && !isDone("week", week) && day === on && now >= s.resetAt) return "week";
  if (s.daily && !isDone("day", day) && now >= eveningMins()) return "day";
  if (s.weekly && !isDone("week", week) && day === addDays(on, 1)) return "week";
  for (const k of ["quarter", "life"] as const) {
    const d = nextDate(k);
    if (d && d <= day) return k;
  }
  return null;
}

/* Moves: the tasks picked in the Weekly Reset. They belong to the week they are for. */
const live = (id: string) => {
  const i = store.items.get(id);
  return i && !i.deleted ? i : null;
};
export const leadOf = (week: string) => said("week", week, "lead");
export type Move = { item: Item; goal: string | null; /** Made in the Weekly Reset, not picked from the tasks */ fresh: boolean };
/** The leading goal's come first, then by day. */
export function movesOf(week: string): Move[] {
  const lead = leadOf(week), when = (i: Item) => `${i.date ?? "9"} ${String(i.start ?? LATE).padStart(4, "0")}`;
  return answersTo("week", "move", week).flatMap((a) => {
    const item = live(a.key!);
    return item ? [{ item, goal: item.goal, fresh: a.text === "new" }] : [];
  }).sort((a, b) => Number(b.goal === lead) - Number(a.goal === lead) || (when(a.item) < when(b.item) ? -1 : 1));
}
export const addMove = (week: string, i: Item, fresh: boolean) => sayEdit("week", week, "move", fresh ? "new" : "picked", { key: i.id, goal: i.goal });
/** A task made for the week goes with the move. One that was there before stays. */
export const dropMove = (week: string, m: Move) => store.save([{ tbl: "answers", id: idOf("week", week, "move", m.item.id), set: { deleted: true } }, ...(m.fresh ? [edit(m.item.id, { deleted: true })] : [])], { undo: "Removed" });

/** A day's one thing: what was chosen the night before, or else the move booked for it. */
export function oneThing(day: string): Item | null {
  const chosen = live(said("day", day, "one"));
  if (chosen && (chosen.date === day || chosen.done)) return chosen;
  return movesOf(weekOf(day)).find((m) => m.item.date === day)?.item ?? null;
}
/** What to offer as a day's one thing, best first. */
export function offers(day: string): Item[] {
  const moves = [...movesOf(weekOf(addDays(day, -1))), ...movesOf(weekOf(day))].map((m) => m.item);
  const there = occurrences(day, day).filter((o) => o.item.kind === "task" && !o.continued).map((o) => o.item);
  const mine = new Set(activeGoals().map((g) => g.id));
  const loose = [...store.items.values()].filter((i) => i.kind === "task" && !i.deleted && !i.date && i.goal && mine.has(i.goal)).sort((a, b) => a.rank - b.rank);
  const all = [...moves.filter((i) => i.date === day), ...moves.filter((i) => i.date && i.date < day), ...there.filter((i) => i.goal && mine.has(i.goal)), ...moves, ...there, ...loose];
  return [...new Set(all)].filter((i) => !i.done);
}
/** Makes a task a day's one thing, moving it there if it isn't yet. That alone finishes the check-in of the day before. */
export function chooseOne(day: string, i: Item) {
  let id = i.id;
  if (i.date !== day) {
    settleTo([id], day);
    if (i.repeat) id = `${id}-moved`;
  }
  store.save([sayEdit("day", day, "one", id, { goal: i.goal })], { undo: false });
  finish("day", addDays(day, -1));
}

export type Win = { date: string; text: string; goal: string | null };
/** What went well, newest first. */
export const wins = (goal?: string, from = "", to = "9"): Win[] => answersTo("day", "win").filter((a) => (goal === undefined || a.goal === goal) && a.date >= from && a.date <= to);

export type Light = "green" | "yellow" | "red";
export const LIGHTS: [Light, string, string][] = [["green", "On Track", "On track"], ["yellow", "Off, With a Plan", "Off track, with a plan"], ["red", "Off, No Plan", "Off track, with no plan"]];
export const lightOf = (week: string, goal: string) => said("week", week, "light", goal) as Light | "";

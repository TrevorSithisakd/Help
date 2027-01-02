import { addDays, daysBetween, nowMins, relativeDay, today, weekOf } from "../planner/dates";
import type { Quick } from "../planner/quickadd";
import { nextDate } from "../planner/repeat";
import { bodyOf, partsOf } from "../planner/select";
import { newId, store, type Edit } from "./store";
import type { Colour, Goal, GoalStatus, Item } from "./types";

export const MAX_ACTIVE = 3;
export const COLOURS: Colour[] = ["blue", "purple", "green", "orange", "pink", "teal"];

export function blankItem(p: Partial<Item>): Item {
  return {
    id: newId(), kind: "task", title: "", goal: null, date: null, end: null, start: null, mins: p.kind === "event" ? 60 : 30,
    done: false, doneAt: null, energy: null, importance: "normal", alerts: null, doneWhen: "", notes: "", rank: Date.now(), repeat: null, until: null, skip: [],
    next: null, moved: null, part: null, subtasks: [], links: [], created: new Date().toISOString(), deleted: false, ...p,
  };
}
const put = (i: Item): Edit => ({ tbl: "items", id: i.id, set: i });
export const edit = (id: string, set: Partial<Item>): Edit => ({ tbl: "items", id, set });

export function addItem(p: Partial<Item>) {
  const i = blankItem(p);
  if (i.repeat?.freq === "month" && i.date) i.repeat = { ...i.repeat, day: Number(i.date.slice(8)) };
  store.save([put(i)], { undo: "Added" });
  return i;
}

/** Adds what was typed in one line, and says where it went. */
export function addQuick({ mins, ...q }: Quick, p: Partial<Item> = {}) {
  const i = addItem({ ...q, ...(mins ? { mins } : {}), ...p });
  return { i, said: wentTo(i) };
}
export const wentTo = (i: Item) => (i.date ? `Added to ${relativeDay(i.date)}` : "Added to Unscheduled");

export function toggleDone(id: string) {
  const { done } = store.items.get(id)!;
  store.save([edit(id, { done: !done, doneAt: done ? null : new Date().toISOString() })], { undo: done ? "Marked not done" : "Marked done" });
}

/** Copies are numbered from the first one, so two devices that each make the same copy give it the same name, and it never doubles up. */
const nextId = (id: string) => {
  const m = id.match(/^(.*)~(\d+)$/);
  return m ? `${m[1]}~${Number(m[2]) + 1}` : `${id}~1`;
};

/**
 * Adds each repeating task on the day it is due, whether or not the one before was finished. Days that passed
 * while the app was closed are filled in too. Each copy is made from the latest one, which then points to it.
 */
export function addDueRepeats(day = today()) {
  const edits: Edit[] = [];
  for (const i of store.items.values()) {
    // A deleted task ends its series, unless only that one day was deleted.
    if (i.kind !== "task" || !i.repeat || i.next || !i.date || (i.deleted && !i.skip.length)) continue;
    let last = i;
    for (let date = nextDate(i.date, i.repeat); date <= day; date = nextDate(date, i.repeat)) {
      // A copy that another device already made, and sent here, is used as it is.
      let id = nextId(last.id);
      for (let c = store.items.get(id); c?.deleted && !c.skip.length; c = store.items.get(id)) id = nextId(id);
      const there = store.items.get(id);
      if (there) {
        edits.push(edit(last.id, { next: id }));
        break;
      }
      const copy = blankItem({
        ...last, id, date, next: null, end: last.end && addDays(date, daysBetween(last.date!, last.end)), done: false, doneAt: null, deleted: false, skip: [], moved: null,
        subtasks: last.subtasks.map((s) => ({ ...s, done: false })), created: new Date().toISOString(),
      });
      edits.push(edit(last.id, { next: copy.id }), { ...put(copy), byApp: true });
      last = copy;
    }
  }
  if (edits.length) store.save(edits, { undo: false });
}
/** The copies of a repeating task made after this one. */
function laterCopies(i: Item) {
  const out: Item[] = [];
  for (let n = i.next && store.items.get(i.next); n; n = n.next && store.items.get(n.next)) out.push(n);
  return out;
}
/** Changes how a task repeats from here on. Without a repeat, no more copies are added. */
export const repeatTask = (i: Item, set: Partial<Item>) =>
  store.save([edit(i.id, set), ...laterCopies(i).map((n) => edit(n.id, { repeat: set.repeat }))], { undo: "Changed" });

export type Scope = "one" | "later" | "all";
/** Finds or makes the record to edit so that only the chosen events of a repeating event change. */
export function scoped(id: string, on: string | null, scope: Scope): { id: string; edits: Edit[] } {
  const i = store.items.get(id)!;
  if (!i.repeat || i.kind !== "event" || !on || scope === "all") return { id, edits: [] };
  if (scope === "later") {
    if (on === i.date) return { id, edits: [] };
    const copy: Item = { ...i, id: newId(), date: on, end: i.end && addDays(on, daysBetween(i.date!, i.end)), skip: i.skip.filter((d) => d >= on) };
    return { id: copy.id, edits: [edit(id, { until: addDays(on, -1), skip: i.skip.filter((d) => d < on) }), put(copy)] };
  }
  const copy: Item = { ...i, id: newId(), date: on, end: i.end && addDays(on, daysBetween(i.date!, i.end)), repeat: null, until: null, skip: [] };
  return { id: copy.id, edits: [edit(id, { skip: [...i.skip, on] }), put(copy)] };
}

/** A task counts as late once its last day has passed. */
const isLate = (i: Item) => i.kind === "task" && !i.done && !!i.date && (i.end ?? i.date) < today();
/** Counts a late task being given a new day, so that the app can ask about one that keeps moving. */
export const counted = (i: Item, date: string | null | undefined): Partial<Item> => (date && date >= today() && isLate(i) ? { moved: (i.moved ?? 0) + 1 } : {});

/** Gives a late task a new day, or none. A repeating task keeps its own days, and a single copy of it moves. */
export function settleTo(ids: string[], date: string | null) {
  const i = store.items.get(ids[0])!;
  const edits = ids.slice(1).map(skipEdit);
  // A time that has already passed today would make it late again at once.
  const start = date && (date > today() || (i.start ?? 0) > nowMins()) ? i.start : null;
  const set = { date, start, end: i.end && date && start === null ? addDays(date, daysBetween(i.date!, i.end)) : null, ...counted(i, date) };
  // Named after the task it stands for, so that two devices doing the same thing end up with one.
  if (i.repeat) edits.push(skipEdit(i.id), put({ ...i, ...set, id: `${i.id}-moved`, repeat: null, next: null, until: null, skip: [] }));
  else edits.push(edit(i.id, set));
  store.save(edits, { undo: "Moved" });
}
/** Takes one day out of a repeating task. Later ones still come. Once its day has passed it stays missed in the history, and the second day says so. */
const skipEdit = (id: string) => {
  const date = store.items.get(id)!.date!;
  return edit(id, { deleted: true, skip: date < today() ? [date, today()] : [date] });
};
export const skipTasks = (ids: string[]) => store.save(ids.map(skipEdit), { undo: "Skipped" });
export const finishTasks = (ids: string[]) => store.save(ids.map((id) => edit(id, { done: true, doneAt: new Date().toISOString() })), { undo: "Marked done" });

/** The task or event a notification was about. For a repeating task that is the copy of that day, which may have been made since. */
export function itemOn(id: string, on: string) {
  let i = store.items.get(id);
  if (i?.kind === "task" && i.repeat) while (i && i.date !== on) i = i.next ? store.items.get(i.next) : undefined;
  return i && !i.deleted ? i : null;
}
/** Done was pressed on a notification, perhaps a while ago. */
export function finishOn(id: string, on: string, at = new Date().toISOString()) {
  const i = itemOn(id, on);
  if (i?.kind === "task" && !i.done) store.save([edit(i.id, { done: true, doneAt: at })], { undo: "Marked done" });
}

/** Parts share their title, goal, importance and energy, each keeping a copy. The rest of the card is kept once, by the first part. */
const SAME = ["title", "goal", "importance", "energy"], ONCE = ["notes", "doneWhen", "subtasks", "links"];
/** The edits for a change made on one card, which for a split task can reach the other parts. */
export function cardEdits(id: string, set: Partial<Item>): Edit[] {
  const i = store.items.get(id), all = i ? partsOf(i) : [];
  if (!i || !all.length) return [edit(id, set)];
  const only = (keep: (f: string) => boolean) => Object.fromEntries(Object.entries(set).filter(([f]) => keep(f))) as Partial<Item>;
  const same = only((f) => SAME.includes(f)), once = only((f) => ONCE.includes(f)), own = only((f) => !SAME.includes(f) && !ONCE.includes(f));
  return [edit(id, own), edit(bodyOf(i).id, once), ...all.map((p) => edit(p.id, same))].filter((e) => Object.keys(e.set).length);
}
/** How long each part gets, in steps of 5 minutes. They always add up to the whole. */
export function partLengths(mins: number, n: number) {
  const each = Math.floor(mins / n / 5) * 5, more = Math.floor((mins - each * n) / 5);
  return Array.from({ length: n }, (_, k) => each + (k < more ? 5 : 0) + (k ? 0 : (mins - each * n) % 5));
}
const partOf = (i: Item, mins: number, n: number) => put(blankItem({ title: i.title, goal: i.goal, importance: i.importance, energy: i.energy, part: i.part ?? i.id, mins, rank: Date.now() + n }));
/** Splits a task. This one becomes the first part and stays where it is, and the others wait under Unscheduled. */
export function splitTask(id: string, n: number) {
  const i = store.items.get(id)!, [first, ...rest] = partLengths(i.mins, n);
  // A task that was split before, and has only this part left, starts afresh.
  store.save([edit(id, { mins: first, part: id, end: null }), ...rest.map((mins, k) => partOf({ ...i, part: id }, mins, k))], { undo: "Split" });
}
export function addPart(id: string) {
  const i = store.items.get(id)!;
  store.save([partOf(i, i.mins, 0)], { undo: "Added" });
}

/** Moves an item. For "all", the whole series shifts by the same number of days. */
export function moveItem(id: string, on: string | null, to: { date: string | null; start: number | null; mins?: number }, scope: Scope) {
  const i = store.items.get(id)!;
  const t = scoped(id, on, scope);
  const wholeSeries = t.id === id && !!i.repeat && i.kind === "event" && !!on;
  const shift = to.date && on ? daysBetween(on, to.date) : 0;
  const date = wholeSeries && i.date ? addDays(i.date, shift) : to.date;
  const base = wholeSeries ? i.date : (on ?? i.date);
  const set: Partial<Item> = { date, start: to.start, end: to.start === null && i.end && base && date ? addDays(date, daysBetween(i.date!, i.end)) : null, ...counted(i, date) };
  if (to.mins !== undefined) set.mins = to.mins;
  if (wholeSeries && shift) {
    set.skip = i.skip.map((d) => addDays(d, shift));
    if (i.until) set.until = addDays(i.until, shift);
  }
  if (i.repeat?.freq === "month" && date && (scope !== "one" || i.kind === "task")) set.repeat = { ...i.repeat, day: Number(date.slice(8)) };
  store.save([...t.edits, edit(t.id, set)], { undo: "Moved" });
  return t.id;
}

export function deleteItem(id: string, on: string | null, scope: Scope) {
  const i = store.items.get(id)!;
  if (i.repeat && i.kind === "task" && scope === "one") store.save([edit(id, { deleted: true, skip: i.date ? [i.date] : [] })], { undo: "Deleted" });
  else if (i.repeat && i.kind === "task") {
    const before = [...store.items.values()].filter((p) => p.next === id);
    store.save([...before.map((p) => edit(p.id, { repeat: null, next: null })), ...[i, ...laterCopies(i)].map((n) => edit(n.id, { deleted: true }))], { undo: "Deleted" });
  } else if (i.repeat && i.kind === "event" && on && scope === "one") store.save([edit(id, { skip: [...i.skip, on] })], { undo: "Deleted" });
  else if (i.repeat && i.kind === "event" && on && scope === "later" && on !== i.date) store.save([edit(id, { until: addDays(on, -1) })], { undo: "Deleted" });
  else if (scope === "all") store.save([edit(id, { deleted: true }), ...partsOf(i).map((p) => edit(p.id, { deleted: true }))], { undo: "Deleted" });
  else {
    // The notes, subtasks and links move on to the next part, so that they stay with the task.
    const rest = bodyOf(i) === i ? partsOf(i).filter((p) => p.id !== id) : [], to = rest[0]?.id;
    store.save([edit(id, { deleted: true }), ...rest.map((p) => edit(p.id, { part: to, ...(p.id === to ? { notes: i.notes, doneWhen: i.doneWhen, subtasks: i.subtasks, links: i.links } : {}) }))], { undo: "Deleted" });
  }
}

export const liveGoals = () => [...store.goals.values()].filter((g) => !g.deleted).sort((a, b) => a.rank - b.rank);
export const activeGoals = () => liveGoals().filter((g) => g.status === "active");

export const blankGoal = (p: Partial<Goal>): Goal => ({
  id: newId(), name: "", colour: "blue", measure: "", due: null, why: "", hurdle: null, plan: null, keep: null, small: null, works: null, doIt: null, checker: null, checkWhen: null,
  status: "later", milestones: [], rank: Date.now(), created: new Date().toISOString(), deleted: false, ...p,
});
export function addGoal(p: Partial<Goal> = {}) {
  const used = new Set(activeGoals().map((g) => g.colour));
  const g = blankGoal({ colour: COLOURS.find((c) => !used.has(c)) ?? "blue", status: activeGoals().length < MAX_ACTIVE ? "active" : "later", ...p });
  store.save([{ tbl: "goals", id: g.id, set: g }], { undo: "Added" });
  return g;
}
/** Two devices can each make a goal active while apart. The lowest ones then move to Later, and every device picks the same ones. */
export function keepToMaxActive() {
  const extra = activeGoals().sort((a, b) => a.rank - b.rank || (a.id < b.id ? -1 : 1)).slice(MAX_ACTIVE);
  if (extra.length) store.save(extra.map((g) => ({ tbl: "goals", id: g.id, set: { status: "later" } })), { undo: false });
  return extra;
}
export const editGoal = (id: string, set: Partial<Goal>, merge?: string) => store.save([{ tbl: "goals", id, set }], { merge });

/** Moves a goal to a state, before another goal there or at the end. A fourth active goal is refused. */
export function moveGoal(id: string, status: GoalStatus, before: string | null) {
  const list = liveGoals().filter((g) => g.status === status && g.id !== id);
  if (status === "active" && list.length >= MAX_ACTIVE) return false;
  const k = before ? list.findIndex((g) => g.id === before) : list.length;
  const a = list[k - 1]?.rank, b = list[k]?.rank;
  const rank = a === undefined ? (b === undefined ? store.goals.get(id)!.rank : b - 1000) : b === undefined ? a + 1000 : (a + b) / 2;
  store.save([{ tbl: "goals", id, set: { status, rank } }], { undo: "Moved" });
  return true;
}

/** Deleting a goal keeps its tasks. They become work with no goal. */
export function deleteGoal(id: string) {
  const mine = [...store.items.values()].filter((i) => i.goal === id);
  store.save([{ tbl: "goals", id, set: { deleted: true } }, ...mine.map((i) => edit(i.id, { goal: null }))], { undo: "Deleted" });
}

export function goalWeek(id: string, day = today()) {
  const mon = weekOf(day), sun = addDays(mon, 6);
  let done = 0, total = 0;
  for (const i of store.items.values())
    if (i.goal === id && i.kind === "task" && !i.deleted && i.date && i.date >= mon && i.date <= sun) {
      total++;
      if (i.done) done++;
    }
  return { done, total };
}

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { addFromOutside } from "./anywhere";
import { activeGoals, addDueRepeats, finishOn, itemOn } from "./data/actions";
import { settings } from "./data/settings";
import { store } from "./data/store";
import type { Item } from "./data/types";
import { phone } from "./desktop";
import { titleOf } from "./components/bits";
import { DAY, usualFor } from "./planner/alerts";
import { checkDay, eveningMins, isDone, nextDate, oneThing, resetDate, weekToClose } from "./planner/checkins";
import { addDays, dayName, nowMins, pad, relativeDay, time, timeRange, today } from "./planner/dates";
import { comingTasks } from "./planner/repeat";
import { occurrences } from "./planner/select";
import { href } from "./router";

/** One notification. Times are local, such as "2027-01-06T08:00". `until` is when showing it late stops being useful. */
export type Reminder = { id: string; at: string; until: string; title: string; body: string; /** The page it opens */ go: string; /** What its buttons are about: an item and its day. Without it there are no buttons */ ref?: string; /** A task can be marked done */ task?: boolean; /** The text when it comes back after Snooze */ again?: string };

/** How long Snooze waits, and how long after that it is still worth showing. scripts/Reminders.kt has the same. */
const SNOOZE = 10, FRESH = 60;
const AHEAD = 30, MOST = 300;
/** A moment that may fall before midnight or after the next one. */
const moment = (day: string, mins: number) => {
  const m = ((mins % DAY) + DAY) % DAY;
  return `${addDays(day, Math.floor(mins / DAY))}T${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
};
/**
 * Keeps an ordinary reminder out of the quiet hours. It waits until they end. If it would be too late by then, it comes as they begin.
 * High importance, and reminders set on the item itself, always come on time.
 */
function hush(at: string, until: string, i: Item, now: string): string {
  const s = settings(), { quietFrom: from, quietTo: to } = s;
  if (!s.quiet || from === to || i.alerts || i.importance === "high") return at;
  const day = at.slice(0, 10), m = Number(at.slice(11, 13)) * 60 + Number(at.slice(14, 16)), night = from > to;
  if (night ? m < from && m >= to : m < from || m >= to) return at;
  const end = moment(night && m >= from ? addDays(day, 1) : day, to), begin = moment(night && m < to ? addDays(day, -1) : day, from);
  return end < until ? end : begin > now ? begin : at;
}
/** The same order on every device, whatever order things were loaded in. */
const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/**
 * How much of a day fits: lines on the screen, how many letters go on one, and letters in all.
 * Measured on Android 15, which shows 10 lines, and Windows 11, which shows 15 (see `xml` in remind.rs). Discord cuts a message at 2,000 letters.
 */
type Room = { lines: number; wide: number; letters: number };
const ROOM: Record<"phone" | "pc" | "discord", Room> = {
  phone: { lines: 10, wide: 40, letters: 1200 },
  pc: { lines: 15, wide: 46, letters: 1200 },
  discord: { lines: Infinity, wide: 80, letters: 1700 },
};
/** Lines that a text takes up, when words that don't fit move to the next one. */
const height = (text: string, wide: number) => {
  let n = 1, used = 0;
  for (const w of text.split(" ")) {
    if (used && used + 1 + w.length > wide) { n += 1; used = 0; }
    used += (used ? 1 : 0) + w.length;
    while (used > wide) { n += 1; used -= wide; }
  }
  return n;
};
const WEIGHT = { high: 0, normal: 1, low: 2 };
/**
 * Everything on a day, in the order it comes: a line for each time, and what has no time together in one, since a notification has little height.
 * When it doesn't all fit, the most important stays, and among equals the earliest.
 */
function wholeDay(all: { item: Item; start: number | null }[], late: number, { lines, wide, letters }: Room) {
  const text = (keep: Set<unknown>) => {
    const mine = all.filter((o) => keep.has(o)), any = mine.filter((o) => o.start === null);
    // One very long title doesn't push out the rest.
    const name = (o: (typeof all)[number]) => { const t = titleOf(o.item); return t.length > 120 ? `${t.slice(0, 119)}…` : t; };
    const out = mine.filter((o) => o.start !== null).map((o) => `${time(o.start!)}: ${name(o)}`);
    if (any.length) out.push(`Any time: ${any.map(name).join(", ")}`);
    if (mine.length < all.length) out.push(`And ${all.length - mine.length} more`);
    if (late) out.push(`${late} overdue`);
    return out;
  };
  const fits = (t: string[]) => t.join("\n").length <= letters && t.reduce((n, l) => n + height(l, wide), 0) <= lines;
  const keep = new Set<unknown>();
  for (const o of all.map((o, k) => ({ o, k })).sort((a, b) => WEIGHT[a.o.item.importance ?? "normal"] - WEIGHT[b.o.item.importance ?? "normal"] || a.k - b.k).map((x) => x.o)) {
    keep.add(o);
    if (!fits(text(keep))) {
      keep.delete(o);
      break;
    }
  }
  return text(keep);
}
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * Everything to announce in the next 30 days. The device keeps this list and shows each one on time, even with the app closed.
 * Discord gets the same list, whether or not this device notifies.
 */
export function plan(discord = false): Reminder[] {
  const s = settings();
  if (!s.notify && !discord) return [];
  const now = moment(today(), nowMins()), from = today(), to = addDays(from, AHEAD), far = addDays(to, 14);
  const out: Reminder[] = [];
  type One = { item: Item; on: string; day: string; start: number | null; continued: boolean; coming?: boolean };
  const all: One[] = [...occurrences(from, far), ...comingTasks(store.items.values(), addDays(from, 1), far).map(({ item, on }) => ({ item: { ...item, done: false, deleted: false }, on, day: on, start: item.start, continued: false, coming: true }))].filter((o) => !o.item.done);
  const byDay = Map.groupBy(all, (o) => o.day);

  if (s.summary) {
    const open = [...store.items.values()].filter((i) => i.kind === "task" && !i.deleted && !i.done && i.date).map((i) => i.end ?? i.date!);
    for (let day = from; day <= to; day = addDays(day, 1)) {
      const mine = (byDay.get(day) ?? []).sort((a, b) => (a.start ?? DAY) - (b.start ?? DAY) || a.item.rank - b.item.rank || order(a.item.id, b.item.id));
      const tasks = mine.filter((o) => o.item.kind === "task").length, events = mine.length - tasks, late = open.filter((d) => d < day).length;
      const shown = wholeDay(mine, late, ROOM[discord ? "discord" : phone ? "phone" : "pc"]);
      out.push({
        id: `morning@${day}`, at: moment(day, s.morning), until: moment(day, Math.min(DAY - 1, s.morning + 600)),
        title: `${dayName(day)}: ${[tasks && count(tasks, "task"), events && count(events, "event")].filter(Boolean).join(" and ") || "nothing planned"}`,
        body: shown.join("\n") || "Open Help to plan your day.", go: phone ? "#/today" : href({ page: "day", date: day }),
      });
    }
  }
  for (const o of all) {
    if (o.continued) continue;
    const go = o.coming ? href({ page: "day", date: o.on }) : href({ page: "item", id: o.item.id, on: o.item.repeat && o.item.kind === "event" ? o.on : null });
    for (const m of o.item.alerts ?? usualFor(o.item, s.alerts)) {
      // Something with no time has no "10 minutes before". A day or more before still works, at the time of the morning summary.
      if (o.start === null && m < DAY) continue;
      const day = addDays(o.on, -Math.floor(m / DAY));
      const wanted = o.start === null ? moment(day, s.morning) : moment(o.on, o.start - m), until = o.start === null ? moment(o.on, 0) : moment(o.on, o.start + (m ? 0 : 15));
      const at = hush(wanted, until, o.item, now);
      // Two that end up at the same moment say the same thing.
      if (at !== wanted && out.some((r) => r.ref === `${o.item.id}/${o.on}` && r.at === at)) continue;
      const when = o.start === null ? "" : timeRange(o.start, o.item.mins);
      const again = `${relativeDay(o.on, at.slice(0, 10))}${when && `, ${when}`}`;
      out.push({
        id: `${o.item.id}@${o.on}@${m}`, at, until, title: titleOf(o.item),
        body: at !== wanted ? again : m === 0 ? `Now, ${when}` : m < DAY ? `In ${m === 60 ? "1 hour" : m % 60 ? `${m} min` : `${m / 60} hours`}, ${when}` : again, go,
        ref: `${o.item.id}/${o.on}`, task: o.item.kind === "task", again,
      });
    }
  }
  // Check-ins come at the time the person chose for them, also in quiet hours. Without a goal there is nothing to check.
  if (activeGoals().length) {
    const say = (kind: "day" | "week" | "quarter" | "life", day: string, mins: number, title: string, body: string) =>
      out.push({ id: `check-${kind}@${day}`, at: moment(day, mins), until: moment(day, mins + 180), title, body, go: href({ page: "check", kind, step: 1 }) });
    for (let week = weekToClose(); s.weekly && resetDate(week) <= to; week = addDays(week, 7)) if (!isDone("week", week)) say("week", resetDate(week), s.resetAt, "Weekly Reset", "10 minutes: how each goal went, and its next move.");
    for (let day = checkDay(); s.daily && day <= to; day = addDays(day, 1)) {
      const one = oneThing(day);
      if (!isDone("day", day)) say("day", day, eveningMins(), "Daily Check-In", one && !one.done ? `Did it happen? ${titleOf(one)}` : "2 minutes: what went well, and tomorrow’s one thing.");
    }
    for (const kind of ["quarter", "life"] as const) {
      const day = nextDate(kind);
      if (day && day >= from && day <= to) say(kind, day, s.resetAt, kind === "quarter" ? "Quarterly Quests" : "Life Compass", kind === "quarter" ? "90 days have passed. Did each goal reach its finish line?" : "A year has passed. Is your compass still true?");
    }
  }
  return out.filter((r) => r.at > now).sort((a, b) => order(a.at, b.at) || order(a.id, b.id)).slice(0, MOST);
}

/** Hands reminders to the device. */
export type Out = {
  set(list: Reminder[]): Promise<void> | void;
  /** False when the person or the system has turned this app's notifications off. */
  allowed(): boolean;
  ask(): void;
  /** Calls back with the page of a notification that was pressed. On Windows a button on one comes this way too. */
  opened(go: (hash: string) => void): Promise<void> | void;
  /** Android answers a button by itself, also with the app closed, and keeps what was done until the planner has it. */
  answers?: { read(): string; taken(n: number): void; on(look: () => void): void };
  /** What Android is keeping back after Snooze. Elsewhere the planner keeps that. */
  snoozed?(): string;
};
type Answers = { answers(): string; answered(n: number): void };
type Bridge = Answers & { snoozed(): string; remind(list: string): void; canNotify(): boolean; askNotify(): void; opened(): string };
export function deviceOut(): Out {
  if (phone) {
    const bridge = (window as never as { Phone: Bridge }).Phone;
    return {
      set: (list) => bridge.remind(JSON.stringify(list)),
      allowed: () => bridge.canNotify(),
      ask: () => bridge.askNotify(),
      opened(go) {
        const look = () => { const hash = bridge.opened(); if (hash) go(hash); };
        look();
        addEventListener("phone-open", look);
      },
      answers: { read: () => bridge.answers(), taken: (n) => bridge.answered(n), on: (look) => addEventListener("phone-answer", look) },
      snoozed: () => bridge.snoozed(),
    };
  }
  return {
    set: (list) => invoke("remind_set", { list: list.map((r) => ({ ...r, at: Date.parse(r.at), until: Date.parse(r.until) })) }),
    allowed: () => true,
    ask: () => {},
    async opened(go) {
      const look = async () => (await invoke<string[]>("remind_opened")).forEach(go);
      await listen("opened", () => void look());
      await look();
    },
  };
}

let out: Out | null = null, sent = "", test: Reminder | null = null, last = Promise.resolve();
export const allowed = () => out?.allowed() ?? true;
export const askToNotify = () => out?.ask();
const localNow = (later = 0) => { const d = new Date(Date.now() + later); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 19); };
const KEPT = "snoozed";
/** What was snoozed and is still to come. Something finished, deleted or moved meanwhile is dropped. */
export async function snoozed(from?: string): Promise<Reminder[]> {
  const list = JSON.parse(from ?? (await store.note(KEPT)) ?? "[]") as Reminder[];
  return list.filter((r) => {
    const [id, on] = r.ref!.split("/"), i = itemOn(id, on);
    return r.at > localNow() && i && !i.done && (i.kind === "event" && i.repeat ? !i.skip.includes(on) : i.date === on);
  });
}
/** Handles Done or Snooze on a notification. False when this is just a page to open. */
export async function answer(hash: string) {
  const [, what, id, on] = hash.match(/^#\/(done|snooze)\/([^/]+)\/(\d{4}-\d\d-\d\d)$/) ?? [];
  if (!what) return false;
  addDueRepeats();
  if (what === "done") finishOn(id, on);
  else {
    const i = itemOn(id, on), ref = `${id}/${on}`;
    if (!i || i.done) return true;
    const day = relativeDay(on), text = i.start === null ? day : `${day}, ${timeRange(i.start, i.mins)}`;
    const r: Reminder = { id: `${id}@${on}@again`, at: localNow(SNOOZE * 60_000), until: localNow((SNOOZE + FRESH) * 60_000), title: titleOf(i), body: text, again: text, go: href({ page: "item", id: i.id, on: i.repeat && i.kind === "event" ? on : null }), ref, task: i.kind === "task" };
    await store.setNote(KEPT, JSON.stringify([...(await snoozed()).filter((o) => o.ref !== ref), r]));
  }
  return true;
}
/** Marks what was finished on Android's notifications. Android forgets it only once it is saved. */
export async function takeAnswers(from: Omit<NonNullable<Out["answers"]>, "on">) {
  const list = JSON.parse(from.read() || "[]") as { ref: string; at: string }[];
  if (!list.length) return;
  addDueRepeats();
  for (const { ref, at } of list) finishOn(...(ref.split("/") as [string, string]), at);
  await store.flush();
  if (!store.failed) from.taken(list.length);
}
/** Everything still to announce: a test, what was snoozed, and the plan. */
export const listFor = async (to: Pick<Out, "snoozed">) => [...(test && test.at > localNow() ? [test] : []), ...(settings().notify ? await snoozed(to.snoozed?.()) : []), ...plan()];
/** One list at a time, in order. A test that is still to come stays in the list whatever changes meanwhile. */
export const sendReminders = () => (last = last.then(async () => {
  const list = out ? await listFor(out) : [], text = JSON.stringify(list);
  if (!out || text === sent) return;
  sent = text;
  // If the device refuses, the next change tries again.
  try { await out.set(list); } catch { sent = ""; }
}));
/** A real notification a few seconds from now, by the same road as the others. */
export async function sendTest() {
  test = { id: `test@${Date.now()}`, at: localNow(5000), until: localNow(605_000), title: "Notifications work", body: "Your summary and reminders will look like this.", go: href({ page: "settings", part: "notifications" }) };
  await sendReminders();
}

export async function startReminders(to: Out) {
  out = to;
  sent = "";
  await to.opened((hash) => hash === "#/add" ? addFromOutside(phone) : void answer(hash).then((was) => (was ? sendReminders() : void (location.hash = hash))));
  const look = () => void takeAnswers(to.answers!);
  if (to.answers) (to.answers.on(look), look());
  let timer = 0;
  const soon = () => (clearTimeout(timer), (timer = window.setTimeout(() => void sendReminders(), 800)));
  store.subscribe(soon);
  // The list covers 30 days from when it was made, so it is made again now and then.
  setInterval(soon, 30 * 60_000);
  addEventListener("focus", soon);
  soon();
  if (phone && settings().notify && !to.allowed() && !(await store.note("asked-notify"))) {
    await store.setNote("asked-notify", "yes");
    // Once the first screen has been drawn, so that the question doesn't come up over an empty one.
    setTimeout(() => to.ask(), 1000);
  }
}

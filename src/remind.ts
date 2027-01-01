import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { settings } from "./data/settings";
import { store } from "./data/store";
import type { Item } from "./data/types";
import { phone } from "./desktop";
import { titleOf } from "./components/bits";
import { DAY, usualFor } from "./planner/alerts";
import { addDays, dayName, nowMins, pad, relativeDay, time, timeRange, today } from "./planner/dates";
import { comingTasks } from "./planner/repeat";
import { occurrences } from "./planner/select";
import { href } from "./router";

/** One notification. Times are local, such as "2027-01-06T08:00". `until` is when showing it late stops being useful. */
export type Reminder = { id: string; at: string; until: string; title: string; body: string; /** The page it opens */ go: string };

const AHEAD = 30, MOST = 300;
/** A moment that may fall before midnight or after the next one. */
const moment = (day: string, mins: number) => {
  const m = ((mins % DAY) + DAY) % DAY;
  return `${addDays(day, Math.floor(mins / DAY))}T${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
};
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Everything to announce in the next 30 days. The device keeps this list and shows each one on time, even with the app closed. */
export function plan(): Reminder[] {
  const s = settings();
  if (!s.notify) return [];
  const now = moment(today(), nowMins()), from = today(), to = addDays(from, AHEAD), far = addDays(to, 14);
  const out: Reminder[] = [];
  type One = { item: Item; on: string; day: string; start: number | null; continued: boolean; coming?: boolean };
  const all: One[] = [...occurrences(from, far), ...comingTasks(store.items.values(), addDays(from, 1), far).map(({ item, on }) => ({ item: { ...item, done: false, deleted: false }, on, day: on, start: item.start, continued: false, coming: true }))].filter((o) => !o.item.done);
  const byDay = Map.groupBy(all, (o) => o.day);

  if (s.summary) {
    const open = [...store.items.values()].filter((i) => i.kind === "task" && !i.deleted && !i.done && i.date).map((i) => i.end ?? i.date!);
    for (let day = from; day <= to; day = addDays(day, 1)) {
      const mine = (byDay.get(day) ?? []).sort((a, b) => (a.start ?? DAY) - (b.start ?? DAY));
      const tasks = mine.filter((o) => o.item.kind === "task").length, events = mine.length - tasks, late = open.filter((d) => d < day).length;
      const lines = mine.map((o) => `${o.start === null ? "Any time" : time(o.start)}: ${titleOf(o.item)}`);
      const shown = lines.length > 6 ? [...lines.slice(0, 5), `And ${lines.length - 5} more`] : lines;
      if (late) shown.push(`${late} overdue`);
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
      const at = o.start === null ? moment(day, s.morning) : moment(o.on, o.start - m);
      const when = o.start === null ? "" : timeRange(o.start, o.item.mins);
      out.push({
        id: `${o.item.id}@${o.on}@${m}`, at, until: o.start === null ? moment(o.on, 0) : moment(o.on, o.start + (m ? 0 : 15)), title: titleOf(o.item),
        body: m === 0 ? `Now, ${when}` : m < DAY ? `In ${m === 60 ? "1 hour" : m % 60 ? `${m} min` : `${m / 60} hours`}, ${when}` : `${relativeDay(o.on, at.slice(0, 10))}${when && `, ${when}`}`, go,
      });
    }
  }
  return out.filter((r) => r.at > now).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).slice(0, MOST);
}

/** Hands reminders to the device. */
export type Out = {
  set(list: Reminder[]): Promise<void> | void;
  /** False when the person or the system has turned this app's notifications off. */
  allowed(): boolean;
  ask(): void;
  /** Calls back with the page of a notification that was pressed. */
  opened(go: (hash: string) => void): Promise<void> | void;
};
type Bridge = { remind(list: string): void; canNotify(): boolean; askNotify(): void; opened(): string };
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
    };
  }
  return {
    set: (list) => invoke("remind_set", { list: list.map((r) => ({ ...r, at: Date.parse(r.at), until: Date.parse(r.until) })) }),
    allowed: () => true,
    ask: () => {},
    async opened(go) {
      await listen<string>("opened", ({ payload }) => go(payload));
      const hash = await invoke<string | null>("remind_opened");
      if (hash) go(hash);
    },
  };
}

let out: Out | null = null, sent = "", test: Reminder | null = null, last = Promise.resolve();
export const allowed = () => out?.allowed() ?? true;
export const askToNotify = () => out?.ask();
const localNow = (later = 0) => { const d = new Date(Date.now() + later); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 19); };
/** One list at a time, in order. A test that is still to come stays in the list whatever changes meanwhile. */
export const sendReminders = () => (last = last.then(async () => {
  const list = [...(test && test.at > localNow() ? [test] : []), ...plan()], text = JSON.stringify(list);
  if (!out || text === sent) return;
  sent = text;
  // If the device refuses, the next change tries again.
  try { await out.set(list); } catch { sent = ""; }
}));
/** A real notification a few seconds from now, by the same road as the others. */
export async function sendTest() {
  test = { id: `test@${Date.now()}`, at: localNow(5000), until: localNow(605_000), title: "Notifications work", body: "Your summary and reminders will look like this.", go: href({ page: "settings" }) };
  await sendReminders();
}

export async function startReminders(to: Out) {
  out = to;
  sent = "";
  await to.opened((hash) => void (location.hash = hash));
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

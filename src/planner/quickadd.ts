import type { Goal, Item, Repeat } from "../data/types";
import { addDays, addMonths, DAYS, daysInMonth, duration, isDate, MONTHS, pad, relativeDay, time, today, weekday } from "./dates";

export type Quick = Pick<Item, "title" | "date" | "start" | "goal" | "repeat"> & { mins: number | null };
const dayAlt = DAYS.map((d) => `${d}|${d.slice(0, 3)}`).join("|") + "|tues|thur|thurs";
const monAlt = MONTHS.map((m) => `${m}|${m.slice(0, 3)}`).join("|") + "|sept";
const second = "(?:other|second|2nd|alternate)";
const dayIdx = (s: string) => DAYS.findIndex((d) => d.toLowerCase().startsWith(s.toLowerCase().slice(0, 3)));
const monIdx = (s: string) => MONTHS.findIndex((m) => m.toLowerCase().startsWith(s.toLowerCase().slice(0, 3)));

/** "stats" is short for "statistics": same first letter, and the rest in order. */
const shortFor = (tag: string, word: string) => {
  let k = 0;
  for (const c of word) if (c === tag[k]) k++;
  return tag.length > 2 && tag[0] === word[0] && k === tag.length;
};

/** Reads plain phrases such as "gym tomorrow 6pm #climb". Anything it doesn't recognise stays in the title. */
export function parseQuick(input: string, goals: Pick<Goal, "id" | "name">[], from = today()): Quick {
  let s = ` ${input.trim()} `;
  let date: string | null = null, start: number | null = null, mins: number | null = null, goal: string | null = null, repeat: Repeat | null = null;
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => boolean | void) => {
    const m = s.match(re);
    if (m && fn(m) !== false) s = s.replace(m[0], " ");
  };
  const upcoming = (i: number) => addDays(from, (i - weekday(from) + 7) % 7);

  take(/\s#([\p{L}\d_-]+)(?=\s)/iu, (m) => {
    const tag = m[1].toLowerCase().replace(/[_-]/g, "");
    const squash = (n: string) => n.toLowerCase().replace(/[^\p{L}\d]/gu, "");
    const g = goals.find((g) => squash(g.name).startsWith(tag)) ?? goals.find((g) => g.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(tag))) ?? goals.find((g) => g.name.toLowerCase().split(/\s+/).some((w) => shortFor(tag, w)));
    if (!g) return false;
    goal = g.id;
  });
  take(/\s(?:every ?day|daily)(?=\s)/i, () => void ((repeat = { freq: "day", every: 1 }), (date = from)));
  take(new RegExp(`\\severy (${second} )?(${dayAlt})(?=\\s)`, "i"), (m) => void ((repeat = { freq: "week", every: m[1] ? 2 : 1 }), (date = upcoming(dayIdx(m[2])))));
  take(new RegExp(`\\s(?:every (?:(\\d+|${second}) )?(day|week|month|year)s?|(weekly|monthly|yearly))(?=\\s)`, "i"), (m) => {
    const word = m[2]?.toLowerCase() ?? { weekly: "week", monthly: "month", yearly: "year" }[m[3].toLowerCase()];
    repeat = { freq: word as Repeat["freq"], every: !m[1] ? 1 : Number(m[1]) || (/^\d+$/.test(m[1]) ? 1 : 2) };
    date ??= from;
  });
  take(/\s(?:for )?(?:(\d+(?:\.\d+)?) ?(?:hours?|hrs?|h)(?: ?(\d+) ?(?:minutes?|mins?|m)?)?|(\d+) ?(?:minutes?|mins?|m))(?=[\s,])/i, (m) => {
    mins = m[3] ? Number(m[3]) : Math.round(Number(m[1]) * 60) + Number(m[2] ?? 0);
    if (mins < 5 || mins > 1440) return (mins = null), false;
  });
  take(/\s(?:at )?(?:(\d{1,2})(?:[:.](\d\d))? ?(am|pm)|([01]?\d|2[0-3]):([0-5]\d)|(noon|midday)|at (\d{1,2}))(?=[\s,])/i, (m) => {
    if (m[6]) return void (start = 720);
    if (m[4]) return void (start = Number(m[4]) * 60 + Number(m[5]));
    const h = Number(m[1] ?? m[7]);
    if (h < 1 || h > 12 || Number(m[2] ?? 0) > 59) return false;
    const pm = m[3] ? m[3].toLowerCase() === "pm" : h < 8 || h === 12;
    start = ((h % 12) + (pm ? 12 : 0)) * 60 + Number(m[2] ?? 0);
  });
  take(/\s(today|tonight|tomorrow|tmr)(?=[\s,])/i, (m) => void (date = /^to(day|night)/i.test(m[1]) ? from : addDays(from, 1)));
  take(/\sin (\d+) (day|week|month)s?(?=[\s,])/i, (m) => {
    const n = Number(m[1]);
    date = m[2].toLowerCase() === "month" ? addMonths(from, n) : addDays(from, n * (m[2].toLowerCase() === "week" ? 7 : 1));
  });
  const dated = (d: number, mo: number, y?: string) => {
    if (d < 1 || mo < 0 || d > daysInMonth(y ? Number(y) : 2024, mo + 1)) return false;
    const at = (yr: number) => `${yr}-${pad(mo + 1)}-${pad(d)}`;
    let c = at(y ? Number(y) : Number(from.slice(0, 4)));
    if (!y && c < from) c = at(Number(from.slice(0, 4)) + 1);
    if (!isDate(c)) return false;
    date = c;
  };
  take(new RegExp(`\\s(?:on )?(\\d{1,2})(?:st|nd|rd|th)? (${monAlt})(?: (\\d{4}))?(?=[\\s,])`, "i"), (m) => dated(Number(m[1]), monIdx(m[2]), m[3]));
  if (!date) take(new RegExp(`\\s(?:on )?(${monAlt}) (\\d{1,2})(?:st|nd|rd|th)?(?: (\\d{4}))?(?=[\\s,])`, "i"), (m) => dated(Number(m[2]), monIdx(m[1]), m[3]));
  if (!date)
    take(new RegExp(`\\s(?:on )?(next )?(${dayAlt})(?=[\\s,])`, "i"), (m) => {
      const d = upcoming(dayIdx(m[2]));
      date = m[1] ? addDays(addDays(from, -weekday(from) + 7), dayIdx(m[2])) : d === from ? addDays(d, 7) : d;
    });
  // A time with no day means the next time that clock time comes round.
  if (start !== null && !date) date = from;
  return { title: s.replace(/\s+/g, " ").replace(/\s,/g, ",").trim().replace(/[,\s]+$/, ""), date, start, mins, goal, repeat };
}

/** What was understood, such as "Tomorrow, 6 pm, Climb outdoors". Empty when it was only a name. */
export const inWords = (q: Quick, goals: Pick<Goal, "id" | "name">[]) =>
  [q.date && relativeDay(q.date), q.start !== null && time(q.start), q.mins && duration(q.mins), q.repeat && "Repeats", goals.find((g) => g.id === q.goal)?.name].filter(Boolean).join(", ");

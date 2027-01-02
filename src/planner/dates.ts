/** Dates are plain local "YYYY-MM-DD" strings. The arithmetic uses UTC so a clock change never shifts a day. */
const ms = (d: string) => Date.parse(d + "T00:00:00Z");
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const DAY = 864e5;
export const pad = (n: number) => String(n).padStart(2, "0");

export const addDays = (d: string, n: number) => iso(ms(d) + n * DAY);
export const daysBetween = (a: string, b: string) => Math.round((ms(b) - ms(a)) / DAY);
/** 0 is Monday */
export const weekday = (d: string) => (new Date(ms(d)).getUTCDay() + 6) % 7;
export const weekOf = (d: string) => addDays(d, -weekday(d));
export const monthOf = (d: string) => d.slice(0, 8) + "01";
export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export function addMonths(d: string, n: number, day = Number(d.slice(8))) {
  const total = Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1 + n;
  const y = Math.floor(total / 12), m = (total % 12) + 1;
  return `${y}-${pad(m)}-${pad(Math.min(day, daysInMonth(y, m)))}`;
}
export const today = () => {
  const n = new Date();
  return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
};
export const nowMins = () => {
  const n = new Date();
  return n.getHours() * 60 + n.getMinutes();
};
export const isDate = (d: string) => /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(ms(d)) && iso(ms(d)) === d;

export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const dayName = (d: string) => DAYS[weekday(d)];
export const dayNum = (d: string) => Number(d.slice(8));
export const monthName = (d: string) => MONTHS[Number(d.slice(5, 7)) - 1];
export const shortDate = (d: string) => `${dayName(d).slice(0, 3)} ${dayNum(d)} ${monthName(d).slice(0, 3)}`;
export const longDate = (d: string) => `${dayName(d)} ${dayNum(d)} ${monthName(d)}`;

export function time(m: number) {
  const h = Math.floor(m / 60) % 24, r = m % 60;
  return `${((h + 11) % 12) + 1}${r ? ":" + pad(r) : ""} ${h < 12 ? "am" : "pm"}`;
}
export const timeRange = (s: number, mins: number) => {
  const a = time(s), b = time(s + mins);
  return `${a.slice(-2) === b.slice(-2) && mins < 720 ? a.slice(0, -3) : a} to ${b}`;
};
export const duration = (m: number) => {
  const h = Math.floor(m / 60), r = m % 60;
  return [h && `${h} hr`, r && `${r} min`].filter(Boolean).join(" ") || "0 min";
};
export const relativeDay = (d: string, from = today()) => {
  const n = daysBetween(from, d);
  return n === 0 ? "Today" : n === 1 ? "Tomorrow" : n === -1 ? "Yesterday" : shortDate(d);
};
/** The same, inside a sentence. */
export const dayWord = (d: string) => (Math.abs(daysBetween(today(), d)) < 2 ? relativeDay(d).toLowerCase() : relativeDay(d));
/** The start of a longer text, ending at a whole word. */
export const brief = (t: string, most = 60) => (t.length <= most ? t : `${t.slice(0, most).replace(/\s+\S*$/, "")}…`);

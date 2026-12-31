/** Reads a clock time such as "2:30pm", "14:30", "230p", "9" or "noon" as minutes from midnight. With no am or pm, it means the next one after `after`, or a daytime hour. */
export function typedTime(text: string, after?: number): number | null {
  const s = text.toLowerCase().replace(/\(.*\)/, "").replace(/[.:](?=[ap]|\s|$)|(?<=[ap])\.|\s/g, "");
  if (s === "noon" || s === "midday") return 720;
  if (s === "midnight") return 0;
  const m = s.match(/^(\d{1,2})(?:[:.]?(\d\d))?(?:([ap])m?)?$/);
  if (!m) return null;
  const h = Number(m[1]), r = Number(m[2] ?? 0);
  if (h > 23 || r > 59 || (m[3] && (h < 1 || h > 12))) return null;
  if (m[3]) return ((h % 12) + (m[3] === "p" ? 12 : 0)) * 60 + r;
  // "14:00", "0:15" and "09:10" can only be read one way.
  if (h > 12 || m[1][0] === "0") return h * 60 + r;
  const am = (h % 12) * 60 + r;
  if (after === undefined) return h < 8 || h === 12 ? am + 720 : am;
  const wait = (t: number) => (t - after + 1440) % 1440 || 1440;
  return wait(am) < wait(am + 720) ? am : am + 720;
}

/** Reads a length such as "50", "1h 20", "1.5 hours", "1:20" or "90 min" as minutes. A bare number up to 4 is hours, and anything larger is minutes. */
export function typedLength(text: string): number | null {
  const s = text.trim().toLowerCase();
  const n = "(\\d+(?:\\.\\d+)?|\\.\\d+)";
  const both = s.match(new RegExp(`^${n} ?(?:hours?|hrs?|h)(?: ?(?:and )?(\\d+) ?(?:minutes?|mins?|m)?)?$`));
  const mins = s.match(/^(\d+) ?(?:minutes?|mins?|m)$/), clock = s.match(/^(\d{1,2}):([0-5]\d)$/), bare = s.match(new RegExp(`^${n}$`));
  const out = both ? Number(both[1]) * 60 + Number(both[2] ?? 0)
    : mins ? Number(mins[1])
    : clock ? Number(clock[1]) * 60 + Number(clock[2])
    : bare ? Number(bare[1]) * (Number(bare[1]) <= 4 || bare[1].includes(".") ? 60 : 1) : 0;
  return Math.round(out) >= 1 && Math.round(out) <= 1440 ? Math.round(out) : null;
}

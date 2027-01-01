import { settings } from "../data/settings";
import { duration } from "../planner/dates";
import { dayLoad } from "../planner/select";

/** How full a day is, next to the limit from Settings. It only tells, and never stops anything. */
export function DayLoad({ day, quiet }: { day: string; /** Speaks only when the day is over the limit */ quiet?: boolean }) {
  const { limit } = settings(), mins = dayLoad(day), over = limit ? mins - limit : 0;
  if (over > 0) return <span className="load over">{quiet ? "" : `${duration(mins)} planned, `}{duration(over)} over{quiet ? " your limit" : ""}</span>;
  return quiet || !mins ? null : <span className="load">{duration(mins)}{limit ? ` of ${duration(limit)}` : ""} planned</span>;
}

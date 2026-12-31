import { useEffect, useRef } from "react";
import { addItem, liveGoals } from "../data/actions";
import { relativeDay } from "../planner/dates";
import { parseQuick } from "../planner/quickadd";
import { toast } from "../ui";

/** True when the current press began with a menu or a half-typed task open. That press only closes it. */
let closing = false;
addEventListener("pointerdown", () => void (closing = !!document.querySelector(".pop, .draft, .scrim, .sidebar.over")), true);
export const pressIsFree = () => !closing;

/** Adds a task where the person clicked. Words such as "45 min" or "#climb" work here too. */
export function addAt(day: string, start: number | null, text: string) {
  if (!text.trim()) return;
  // Typed days count from today. Everything else belongs to the day that was clicked.
  const fromToday = /\b(today|tonight|tomorrow|tmr|in \d+ (day|week|month)s?)\b/i.test(text);
  const { mins, ...q } = parseQuick(text, liveGoals(), fromToday ? undefined : day);
  const i = addItem({ ...q, title: q.title || text.trim(), ...(mins ? { mins } : {}), date: q.date ?? day, start: q.start ?? start });
  if (i.date !== day) toast(`Added to ${relativeDay(i.date!)}`, true);
}

/** The name field that opens where the person clicked. Enter or clicking away keeps it, Escape or no name drops it. */
export function DraftName({ done }: { done: (text: string | null) => void }) {
  const over = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const finish = (text: string | null) => {
    if (over.current) return;
    over.current = true;
    done(text);
  };
  useEffect(() => void input.current?.scrollIntoView({ block: "nearest" }), []);
  return (
    <input ref={input} className="draft" type="text" aria-label="Task name" placeholder="New task" autoFocus onBlur={(e) => finish(e.target.value)} onKeyDown={(e) => {
      if (e.key === "Enter") finish(e.currentTarget.value);
      if (e.key === "Escape") (e.stopPropagation(), finish(null));
    }} />
  );
}

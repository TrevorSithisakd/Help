import { useEffect, useRef, useState } from "react";
import { addItem, liveGoals } from "../data/actions";
import type { Item } from "../data/types";
import { relativeDay, timeRange } from "../planner/dates";
import { parseQuick } from "../planner/quickadd";
import { toast } from "../ui";

/** True when the current press began with a menu or a half-typed task open. That press only closes it. */
let closing = false;
addEventListener("pointerdown", () => void (closing = !!document.querySelector(".pop, .draft, .scrim, .sidebar.over")), true);
export const pressIsFree = () => !closing;

/** Adds a task or event where the person clicked. Words such as "45 min" or "#climb" work here too. */
function addAt(day: string, start: number | null, text: string, kind: Item["kind"]) {
  // Typed days count from today. Everything else belongs to the day that was clicked.
  const fromToday = /\b(today|tonight|tomorrow|tmr|in \d+ (day|week|month)s?)\b/i.test(text);
  const { mins, ...q } = parseQuick(text, liveGoals(), fromToday ? undefined : day);
  const i = addItem({ ...q, kind, title: q.title || text.trim(), ...(mins ? { mins } : {}), date: q.date ?? day, start: q.start ?? start });
  if (i.date !== day) toast(`Added to ${relativeDay(i.date!)}`, true);
  return i;
}

const KINDS: [Item["kind"], string][] = [["task", "Task"], ["event", "Event"]];
const top = (m: number) => `${(m / 1440) * 100}%`;
/**
 * The small card that opens where the person clicked or drew. It starts as a task after a click and an event after a drag,
 * and can be switched. Enter or clicking away keeps it. No name, Escape, or Backspace or Delete while it is empty drops it.
 */
export function DraftCard({ day, start = null, drawn, kind: first = "task", close }: { day: string; start?: number | null; /** The length that was drawn */ drawn?: number; kind?: Item["kind"]; close: () => void }) {
  const [kind, setKind] = useState(first);
  const over = useRef(false);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const mins = drawn ?? (kind === "event" ? 60 : 30);
  const finish = (keep: boolean, stay = false) => {
    if (over.current) return;
    over.current = true;
    const text = input.current!.value.trim();
    close();
    if (!keep || !text) return;
    const i = drawn && start !== null ? addItem({ kind, title: text, date: day, start, mins: drawn }) : addAt(day, start, text, kind);
    // After Enter the new card has the focus, so Delete or Backspace takes it away again.
    if (stay) setTimeout(() => document.querySelector<HTMLElement>(`:is([data-block="${i.id}"] a, a[data-item="${i.id}"])`)?.focus({ preventScroll: true }));
  };
  useEffect(() => void box.current?.scrollIntoView({ block: "nearest" }), []);
  return (
    <div ref={box} className={`new-task g-none ${start === null ? "chip" : "block ghost"}`} style={start === null ? undefined : { top: top(start), minHeight: top(mins), left: 2, right: 3 }}
      onPointerDown={(e) => e.stopPropagation()} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && finish(true)}
      onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), finish(false))}>
      <input ref={input} className="draft" type="text" aria-label={kind === "task" ? "Task name" : "Event name"} placeholder={kind === "task" ? "New task" : "New event"} autoFocus onKeyDown={(e) => {
        if (e.key === "Enter") (e.preventDefault(), finish(true, true));
        if ((e.key === "Backspace" || e.key === "Delete") && !e.currentTarget.value && !e.repeat) (e.preventDefault(), finish(false));
      }} />
      <div className="segment" role="group" aria-label="Kind">
        {KINDS.map(([k, name]) => <button key={k} type="button" aria-pressed={kind === k} onMouseDown={(e) => e.preventDefault()} onClick={() => (setKind(k), input.current?.focus())}>{name}</button>)}
      </div>
      {start !== null && <span className="t-sub dim">{timeRange(start, mins)}</span>}
    </div>
  );
}

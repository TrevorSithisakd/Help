import { useState } from "react";
import { addItem, toggleDone } from "../data/actions";
import type { Item } from "../data/types";
import { duration, relativeDay, time, today } from "../planner/dates";
import { parseQuick } from "../planner/quickadd";
import { liveGoals } from "../data/actions";
import { href } from "../router";
import { toast } from "../ui";
import { Check, Extras, Icon, titleOf } from "./bits";
import { reorder, startDrag, useDrag } from "./drag";

export function TaskRow({ i, late }: { i: Item; late?: boolean }) {
  const drag = useDrag();
  const drop = drag?.drop;
  const mark = drop?.kind === "row" && drop.id === i.id ? (drop.after ? " below" : " above") : "";
  const when = !i.date ? duration(i.mins) : late ? relativeDay(i.date) : i.start === null ? "Any time" : time(i.start);
  return (
    <li data-row={i.id} className={`task${i.done ? " done" : ""}${late ? " late" : ""}${drag?.item.id === i.id ? " lifted" : ""}${mark}`} onPointerDown={(e) => startDrag(e, i, null, "move")}>
      <Check i={i} onToggle={() => toggleDone(i.id)} />
      <a
        href={href({ page: "item", id: i.id, on: null })}
        draggable={false}
        onKeyDown={(e) => {
          if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
          e.preventDefault();
          const row = e.currentTarget.parentElement!;
          const to = (e.key === "ArrowUp" ? row.previousElementSibling : row.nextElementSibling) as HTMLElement | null;
          if (to) reorder(i.id, to.dataset.row!, e.key === "ArrowDown");
        }}
      >
        <span className="grow">
          <b>{titleOf(i)}</b>
          <span className="meta t-sub"><Extras i={i} /></span>
        </span>
        <span className="when t-callout">{when}</span>
      </a>
    </li>
  );
}

/** The one-line way in. Words it understands become the date, time, length, goal and repeat. */
export function QuickAdd({ kind = "task", day, focus, onAdded }: { kind?: Item["kind"]; day?: string; focus?: boolean; onAdded?: () => void }) {
  const [text, setText] = useState("");
  const q = text.trim() ? parseQuick(text, liveGoals()) : null;
  const add = () => {
    if (!q?.title) return;
    const { mins, ...rest } = q;
    const i = addItem({ ...rest, kind, ...(mins ? { mins } : {}), date: q.date ?? (kind === "event" ? (day ?? today()) : null) });
    setText("");
    toast(i.date ? `Added to ${relativeDay(i.date)}` : "Added to Unscheduled", true);
    onAdded?.();
  };
  const goal = q?.goal && liveGoals().find((g) => g.id === q.goal)?.name;
  const read = q && [q.date && relativeDay(q.date), q.start !== null && time(q.start), q.mins && duration(q.mins), q.repeat && "Repeats", goal].filter(Boolean).join(", ");
  return (
    <form onSubmit={(e) => (e.preventDefault(), add())}>
      <label className="quick">
        <Icon n="plus" size={15} />
        <span className="sr">{kind === "event" ? "Add an event" : "Add a task"}</span>
        <input type="text" value={text} autoFocus={focus} onChange={(e) => setText(e.target.value)} placeholder={kind === "event" ? "Try “lunch Friday noon”" : "Try “gym tomorrow 6pm”"} />
      </label>
      {q && <p className="t-sub dim" style={{ padding: "0.375rem 0.625rem 0" }} role="status">{q.title ? read || (kind === "event" ? "All day" : "No date, so it goes to Unscheduled") : "Add a name"}</p>}
    </form>
  );
}

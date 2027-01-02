import { useEffect, useRef, useState } from "react";
import { liveGoals, MAX_ACTIVE, moveGoal } from "../data/actions";
import { store, useStore } from "../data/store";
import type { Goal, GoalStatus } from "../data/types";
import { shortDate } from "../planner/dates";
import { href } from "../router";
import { toast } from "../ui";
import { goalName, Icon, Signal } from "../components/bits";
import { whenHeld } from "../components/drag";
import { phone } from "../desktop";
import { LABEL } from "./GoalPage";

type Held = { id: string; x: number; y: number; over: GoalStatus | null; before: string | null };
const STATES: GoalStatus[] = ["active", "later", "done"];
const HINT: Record<GoalStatus, string> = { active: phone ? "Hold and drag a goal here to work on it now" : "Drag a goal here to work on it now", later: phone ? "Hold and drag a goal here to save it for later" : "Drag a goal here to save it for later", done: phone ? "Hold and drag a goal here when you’ve reached it" : "Drag a goal here when you’ve reached it" };

export function GoalsPage() {
  useStore();
  const [held, setHeld] = useState<Held | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), []);
  const all = liveGoals();
  const active = all.filter((g) => g.status === "active");
  const full = (st: GoalStatus) => st === "active" && active.length >= MAX_ACTIVE && !active.some((g) => g.id === held?.id);

  const put = (id: string, to: GoalStatus, before: string | null) => {
    const from = store.goals.get(id)!.status;
    if (!moveGoal(id, to, before)) toast(`You already have ${MAX_ACTIVE} active goals. Move one to Later or Done first.`);
    else if (from !== to) toast(`Moved “${goalName(id)}” to ${LABEL[to]}`, true);
  };

  const lift = (e: React.PointerEvent, g: Goal) => {
    if (e.button !== 0) return;
    const { clientX: x0, clientY: y0 } = e;
    whenHeld(e, () => begin(g, x0, y0));
  };
  const begin = (g: Goal, x0: number, y0: number) => {
    let now: Held | null = null;
    const move = (ev: PointerEvent) => {
      const { clientX: x, clientY: y } = ev;
      if (!now && Math.hypot(x - x0, y - y0) < 4) return;
      ev.preventDefault();
      document.body.style.cursor = "grabbing";
      document.body.style.userSelect = "none";
      const box = document.elementsFromPoint(x, y).map((el) => el.closest<HTMLElement>("[data-goals]")).find(Boolean);
      const rows = [...(box?.querySelectorAll<HTMLElement>("[data-goal]") ?? [])].filter((r) => r.dataset.goal !== g.id);
      const next = rows.find((r) => { const b = r.getBoundingClientRect(); return y < b.top + b.height / 2; });
      now = { id: g.id, x, y, over: (box?.dataset.goals as GoalStatus) ?? null, before: next?.dataset.goal ?? null };
      setHeld(now);
    };
    const stop = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", stop);
      removeEventListener("keydown", esc, true);
      document.body.style.cursor = document.body.style.userSelect = "";
      cancel.current = null;
      setHeld(null);
    };
    const esc = (ev: KeyboardEvent) => ev.key === "Escape" && (ev.stopPropagation(), stop());
    const up = () => {
      const drop = now;
      // Letting go over the goal's own name must not also open its page.
      if (drop) addEventListener("click", (c) => (c.preventDefault(), c.stopPropagation()), { capture: true, once: true, signal: AbortSignal.timeout(50) });
      stop();
      if (drop?.over) put(drop.id, drop.over, drop.before);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", stop);
    addEventListener("keydown", esc, true);
    cancel.current = stop;
  };

  /** Alt and the arrow keys do the same as dragging: past the end of a list, a goal moves to the next one. */
  const step = (e: React.KeyboardEvent, g: Goal, list: Goal[]) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const down = e.key === "ArrowDown", k = list.indexOf(g), to = k + (down ? 1 : -1);
    if (list[to]) put(g.id, g.status, down ? (list[to + 1]?.id ?? null) : list[to].id);
    else {
      const st = STATES[STATES.indexOf(g.status) + (down ? 1 : -1)];
      if (st) put(g.id, st, down ? (all.find((x) => x.status === st)?.id ?? null) : null);
    }
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-goal="${g.id}"] a`)?.focus());
  };

  return (
    <main className="page"><article>
      {!phone && <h1 className="t-large">All Goals</h1>}
      {phone && <a className="check-row" href="#/check"><Icon n="check-in" /><span className="grow"><b>Check-Ins</b></span><Icon n="right" /></a>}
      {!all.length && <p className="dim">No goals yet. {phone ? "Tap + to add one." : "Add one from the sidebar."}</p>}
      {all.length > 0 && STATES.map((st) => {
        const list = all.filter((g) => g.status === st);
        const over = held?.over === st;
        const others = list.filter((g) => g.id !== held?.id);
        return (
          <section key={st} data-goals={st} aria-label={LABEL[st]} className={`goal-state${over ? (full(st) ? " full" : " target") : ""}`}>
            <div className="sect-head"><h2 className="t-title3">{LABEL[st]}</h2><span className="t-callout dim">{over && full(st) ? "Full. Move one out first" : st === "active" ? `${list.length} of ${MAX_ACTIVE}` : list.length}</span></div>
            <ul>
              {list.map((g) => {
                const mark = !over || full(st) ? "" : held!.before === g.id ? " above" : !held!.before && g === others.at(-1) ? " below" : "";
                return (
                  <li key={g.id} data-goal={g.id} className={`line goal-row g-${g.colour}${held?.id === g.id ? " lifted" : ""}${mark}`} onPointerDown={(e) => lift(e, g)}>
                    <span className="dot" />
                    <a className="grow" draggable={false} href={href({ page: "goal", id: g.id })} onKeyDown={(e) => step(e, g, list)}>{goalName(g.id)}</a>
                    {st === "active" && <Signal g={g} short />}{g.due && <span className="t-callout dim">{shortDate(g.due)}</span>}
                  </li>
                );
              })}
              {!list.length && <li className="line dim">{HINT[st]}</li>}
            </ul>
          </section>
        );
      })}
      {held && <div className={`carry row g-${store.goals.get(held.id)!.colour}`} style={{ left: held.x + 12, top: held.y + 8 }}><span className="dot" />{goalName(held.id)}</div>}
    </article></main>
  );
}

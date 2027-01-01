import { useSyncExternalStore } from "react";
import { edit, moveItem, type Scope } from "../data/actions";
import { store } from "../data/store";
import type { Item } from "../data/types";
import { partsOf } from "../planner/select";
import { setUi, toast } from "../ui";
import { openMenu } from "./CardMenu";

export type Drop = { kind: "time"; day: string; start: number; mins: number } | { kind: "allday"; day: string } | { kind: "list" } | { kind: "row"; id: string; after: boolean } | null;
export type Drag = { item: Item; on: string | null; mode: "move" | "resize"; drop: Drop; x: number; y: number } | null;

let drag: Drag = null;
const listeners = new Set<() => void>();
const set = (d: Drag) => {
  drag = d;
  listeners.forEach((l) => l());
};
export const useDrag = () => useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => drag);

export const SNAP = 15;
export const snap = (m: number) => Math.round(m / SNAP) * SNAP;
export const minutesAt = (col: Element, y: number) => {
  const r = col.getBoundingClientRect();
  return ((y - r.top) / r.height) * 1440;
};
const at = (x: number, y: number, sel: string) => document.elementsFromPoint(x, y).map((e) => e.closest(sel)).find(Boolean) as HTMLElement | undefined;

/** Asks which ones to change when the item is one of a repeating series, or to delete when it is part of a split task. */
export function withScope(i: Item, on: string | null, verb: string, run: (s: Scope) => void, danger = false) {
  const task = i.kind === "task", parts = verb === "Delete" ? partsOf(i).length : 0;
  if (!parts && (!i.repeat || (task ? verb !== "Delete" : !on))) return run("all");
  const pick = (s: Scope) => () => {
    setUi({ ask: null });
    run(s);
  };
  if (parts) return setUi({ ask: { title: "Delete part of a task", text: `“${i.title || "New task"}” is split into ${parts} parts. Delete only this part, or the whole task?`, choices: [{ label: "This Part", pick: pick("one"), danger }, { label: "Whole Task", pick: pick("all"), danger }] } });
  setUi({
    ask: {
      title: `${verb} repeating ${i.kind}`,
      text: task ? `“${i.title || "New task"}” repeats. Delete only this one, or stop it from here on?` : `“${i.title || "New event"}” repeats. Which events do you want to change?`,
      choices: task ? [{ label: "This Task", pick: pick("one"), danger }, { label: "This and Later Tasks", pick: pick("later"), danger }] : [{ label: "This Event", pick: pick("one"), danger }, { label: "This and Later Events", pick: pick("later"), danger }, { label: "All Events", pick: pick("all"), danger }],
    },
  });
}

/** True while something is held on a touch screen, so the page under it must not scroll. */
let holding = false;
document.addEventListener("touchmove", (e) => holding && e.preventDefault(), { passive: false });
document.addEventListener("contextmenu", (e) => holding && e.preventDefault());
/**
 * A mouse can drag straight away. A finger has to press and hold first, because a quick swipe scrolls.
 * Runs `begin` at once for a mouse, and after a short hold for a finger that stays still.
 */
export function whenHeld(e: React.PointerEvent, begin: () => void) {
  if (e.pointerType !== "touch") return begin();
  const { clientX: x, clientY: y } = e;
  const timer = setTimeout(() => {
    holding = true;
    navigator.vibrate?.(12);
    begin();
  }, 380);
  const stray = (ev: PointerEvent) => !holding && Math.hypot(ev.clientX - x, ev.clientY - y) > 8 && end();
  const end = () => {
    clearTimeout(timer);
    holding = false;
    for (const t of ["pointerup", "pointercancel"]) removeEventListener(t, end);
    removeEventListener("pointermove", stray);
  };
  for (const t of ["pointerup", "pointercancel"]) addEventListener(t, end);
  addEventListener("pointermove", stray);
}

export function startDrag(e: React.PointerEvent, item: Item, on: string | null, mode: "move" | "resize", grab = 0) {
  if (e.button !== 0) return;
  const { clientX: x0, clientY: y0 } = e;
  const card = e.pointerType === "touch" ? (e.target as Element) : null;
  whenHeld(e, () => beginDrag(x0, y0, item, on, mode, grab, card));
}
/** `card` is what a finger holds. Letting go without moving opens its menu. */
function beginDrag(x0: number, y0: number, item: Item, on: string | null, mode: "move" | "resize", grab: number, card: Element | null) {
  let live = false;
  let scroller: HTMLElement | null = null;
  let last = { x: x0, y: y0 };
  let frame = 0;

  const aim = (x: number, y: number): Drop => {
    if (mode === "resize") {
      const col = document.querySelector<HTMLElement>(`[data-col="${on}"]`);
      if (!col || item.start === null) return null;
      return { kind: "time", day: on!, start: item.start, mins: Math.max(SNAP, snap(minutesAt(col, y)) - item.start) };
    }
    const row = at(x, y, "[data-row]");
    if (row && row.dataset.row !== item.id && item.kind === "task") {
      const other = store.items.get(row.dataset.row!);
      if (other && (row.closest("[data-list]") as HTMLElement)?.dataset.list === listOf(item)) {
        const r = row.getBoundingClientRect();
        return { kind: "row", id: other.id, after: y > r.top + r.height / 2 };
      }
    }
    const all = at(x, y, "[data-allday]");
    if (all) return { kind: "allday", day: all.dataset.allday! };
    const hours = at(x, y, "[data-hours]");
    const col = hours && at(x, y, "[data-col]");
    if (col) {
      const mins = item.start === null && item.kind === "event" ? 60 : item.mins;
      return { kind: "time", day: col.dataset.col!, start: Math.max(0, Math.min(1440 - SNAP, snap(minutesAt(col, y) - grab))), mins };
    }
    if (item.kind === "task" && at(x, y, "[data-list='unscheduled']")) return { kind: "list" };
    return null;
  };
  const update = () => set({ item, on, mode, drop: aim(last.x, last.y), x: last.x, y: last.y });
  /** Scrolls the hours when the pointer nears the top or bottom. */
  const roll = () => {
    if (scroller) {
      const r = scroller.getBoundingClientRect();
      const inside = last.x > r.left && last.x < r.right;
      const by = !inside ? 0 : last.y < r.top + 28 && last.y > r.top - 20 ? -8 : last.y > r.bottom - 28 ? 8 : 0;
      if (by) {
        scroller.scrollTop += by;
        update();
      }
    }
    frame = requestAnimationFrame(roll);
  };
  const move = (ev: PointerEvent) => {
    last = { x: ev.clientX, y: ev.clientY };
    if (!live && Math.hypot(last.x - x0, last.y - y0) < 4) return;
    if (!live) {
      live = true;
      scroller = document.querySelector("[data-hours]");
      frame = requestAnimationFrame(roll);
      document.body.style.cursor = mode === "resize" ? "ns-resize" : "grabbing";
      document.body.style.userSelect = "none";
    }
    ev.preventDefault();
    update();
  };
  const stop = () => {
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", stop);
    removeEventListener("keydown", esc, true);
    cancelAnimationFrame(frame);
    document.body.style.cursor = document.body.style.userSelect = "";
    set(null);
  };
  const esc = (ev: KeyboardEvent) => ev.key === "Escape" && (ev.stopPropagation(), stop());
  const up = () => {
    const drop = drag?.drop ?? null;
    if (live || card) addEventListener("click", (c) => (c.preventDefault(), c.stopPropagation()), { capture: true, once: true, signal: AbortSignal.timeout(50) });
    stop();
    if (live && drop) finish(item, on, drop);
    if (!live && card) openMenu(card, x0, y0);
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", up);
  addEventListener("pointercancel", stop);
  addEventListener("keydown", esc, true);
}

const listOf = (i: Item) => (i.date ? "day" : "unscheduled");

function finish(item: Item, on: string | null, drop: NonNullable<Drop>) {
  if (drop.kind === "row") return reorder(item.id, drop.id, drop.after);
  if (drop.kind === "list") {
    if (item.date) (store.save([edit(item.id, { date: null, start: null, end: null })], { undo: "Unscheduled" }), toast("Moved to Unscheduled", true));
    return;
  }
  const to = drop.kind === "allday" ? { date: drop.day, start: null } : { date: drop.day, start: drop.start, mins: drop.mins };
  if (to.date === (on ?? item.date) && to.start === item.start && (!("mins" in to) || to.mins === item.mins)) return;
  withScope(item, on, "Move", (s) => moveItem(item.id, on, to, s));
}

/** Puts a task just before or after another by giving it a rank between its new neighbours. */
export function reorder(id: string, target: string, after: boolean) {
  const rows = [...document.querySelectorAll<HTMLElement>(`[data-row="${target}"]`)][0]?.closest("[data-list]")?.querySelectorAll<HTMLElement>("[data-row]");
  const ids = [...(rows ?? [])].map((r) => r.dataset.row!).filter((r) => r !== id);
  const k = ids.indexOf(target) + (after ? 1 : 0);
  const rank = (i?: string) => (i ? store.items.get(i)!.rank : undefined);
  const a = rank(ids[k - 1]), b = rank(ids[k]);
  store.save([edit(id, { rank: a === undefined ? (b ?? 0) - 1000 : b === undefined ? a + 1000 : (a + b) / 2 })], { undo: "Reordered" });
}

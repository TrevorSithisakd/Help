import { useEffect, useRef } from "react";
import { deleteItem, toggleDone } from "../data/actions";
import { store } from "../data/store";
import type { Item } from "../data/types";
import { go, parse } from "../router";
import { getUi, setUi, toast, useUi } from "../ui";
import { Icon, Pop, titleOf } from "./bits";
import { withScope } from "./drag";

/** Deletes a task or event, after asking which ones if it repeats. */
export function removeItem(i: Item, on: string | null, then?: () => void) {
  withScope(i, on, "Delete", (s) => (deleteItem(i.id, on, s), toast(`Deleted “${titleOf(i)}”`, true), then?.()), true);
}

/** The task or event whose card this is part of, and the day it stands on if it repeats. */
function cardAt(el: Element | null) {
  const card = el?.closest(".block:not(.ghost), .chip:not(.new-task), .task, .month-item, [data-card]");
  const link = card?.matches("a") ? card : card?.querySelector('a[href^="#/item/"]');
  const r = link && parse(link.getAttribute("href")!);
  const i = r && r.page === "item" ? store.items.get(r.id) : null;
  return i && !i.deleted && r?.page === "item" ? { i, on: r.on } : null;
}

/** Delete or Backspace removes the card that has the focus. */
export function removeFocused() {
  const c = cardAt(document.activeElement);
  if (c) removeItem(c.i, c.on);
  return !!c;
}

export function openMenu(el: Element | null, x: number, y: number) {
  const c = cardAt(el);
  if (c && !getUi().ask) setUi({ menu: { id: c.i.id, on: c.on, x, y } });
  return !!c;
}
document.addEventListener("contextmenu", (e) => !e.defaultPrevented && openMenu(e.target as Element, e.clientX, e.clientY) && e.preventDefault());

/** The menu of a card, opened with a right-click, or by pressing and holding on the phone. */
export function CardMenu() {
  const { menu } = useUi();
  const box = useRef<HTMLDivElement>(null);
  const i = menu && store.items.get(menu.id);
  useEffect(() => {
    if (!menu) return;
    box.current?.querySelector("button")?.focus({ preventScroll: true });
    const close = () => setUi({ menu: null });
    addEventListener("hashchange", close);
    return () => removeEventListener("hashchange", close);
  }, [menu]);
  if (!menu || !i) return null;
  const pick = (run: () => void) => () => (setUi({ menu: null }), run());
  return (
    <div ref={box} className="card-menu" key={`${menu.id} ${menu.x} ${menu.y}`} style={{ left: menu.x, top: `min(${menu.y}px, 100vh - 8.5rem)` }}>
      <Pop close={() => setUi({ menu: null })} label={titleOf(i)} left>
        <button type="button" className="menu-item" onClick={pick(() => go({ page: "item", id: i.id, on: menu.on }))}><Icon n="right" size={14} /><span className="grow">Open</span></button>
        {i.kind === "task" && <button type="button" className="menu-item" onClick={pick(() => toggleDone(i.id))}><Icon n="check" size={14} /><span className="grow">{i.done ? "Mark Not Done" : "Mark Done"}</span></button>}
        <button type="button" className="menu-item danger" onClick={pick(() => removeItem(i, menu.on))}><Icon n="trash" size={14} /><span className="grow">Delete</span></button>
      </Pop>
    </div>
  );
}

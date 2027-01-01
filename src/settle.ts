import { store } from "./data/store";
import { nowMins, today } from "./planner/dates";
import { dayTasks } from "./planner/select";
import { parse } from "./router";
import { getUi, setUi } from "./ui";

/** Before this time it is still last night for someone staying up late. */
const MORNING = 240;

/** The first time the planner is looked at each day, it shows what is overdue. Each device asks once, and only on a page that isn't about one thing. */
export function startSettling() {
  let busy = false;
  const look = async () => {
    const r = parse(location.hash), ui = getUi();
    const typing = (document.activeElement as HTMLElement | null)?.matches("input:not([type=checkbox]), textarea, [contenteditable=true]");
    if (busy || document.hidden || nowMins() < MORNING || !("date" in r || r.page === "today" || r.page === "goals") || ui.ask || ui.adding || ui.menu || ui.settling || typing) return;
    busy = true;
    const day = today();
    // Help may have been opened just to add something. Then it asks next time.
    if ((await store.note("settle-asked")) !== day && !getUi().adding) {
      await store.setNote("settle-asked", day);
      if (dayTasks(day).overdue.length) setUi({ settling: true });
    }
    busy = false;
  };
  void look();
  for (const e of ["focus", "hashchange"]) addEventListener(e, () => void look());
  document.addEventListener("visibilitychange", () => void look());
}

import { useSyncExternalStore } from "react";
import { phone } from "./desktop";
import type { Kind } from "./data/types";
import { isDate, today } from "./planner/dates";

export type View = "day" | "week" | "month";
export type Route = { page: View; date: string } | { page: "item"; id: string; on: string | null } | { page: "goal"; id: string } | { page: "today" } | { page: "goals" } | { page: "settings"; /** Without one, it is the list on the phone and the first part on the PC */ part: string | null } | { page: "gps"; id: string; step: number } | { page: "check"; /** Without one, it is the page that lists them */ kind: Kind | null; step: number };
const KINDS: string[] = ["day", "week", "quarter", "life"];

addEventListener("hashchange", () => void visit++);
const sub = (f: () => void) => {
  addEventListener("hashchange", f);
  return () => removeEventListener("hashchange", f);
};
export function parse(hash: string): Route {
  const [page, arg, on] = hash.replace(/^#\/?/, "").split("/");
  if (page === "item" && arg) return { page, id: arg, on: on && isDate(on) ? on : null };
  if (page === "goal" && arg) return { page, id: arg };
  const step = Math.max(1, Number(on) || 1);
  if (page === "gps" && arg) return { page, id: arg, step };
  if (page === "check") return { page, kind: KINDS.includes(arg) ? (arg as Kind) : null, step };
  if (page === "goals") return { page };
  if (page === "settings") return { page, part: arg || null };
  if (phone && page !== "day" && page !== "week" && page !== "month") return { page: "today" };
  return { page: page === "day" || page === "month" ? page : "week", date: arg && isDate(arg) ? arg : today() };
}
export const useHash = () => useSyncExternalStore(sub, () => location.hash);
export const href = (r: Route) =>
  r.page === "item" ? `#/item/${r.id}${r.on ? "/" + r.on : ""}` : r.page === "goal" ? `#/goal/${r.id}` : r.page === "gps" ? `#/gps/${r.id}${r.step > 1 ? `/${r.step}` : ""}` : r.page === "check" ? `#/check${r.kind ? `/${r.kind}` : ""}${r.step > 1 ? `/${r.step}` : ""}` : r.page === "settings" ? `#/settings${r.part ? `/${r.part}` : ""}` : r.page === "goals" || r.page === "today" ? `#/${r.page}` : `#/${r.page}/${r.date}`;

let depth = 0;
export const go = (r: Route) => void (location.hash = href(r));
/** Changes on every real move but not on swap(), so a page keeps its focus when only its address changes. */
export let visit = 0;
export const swap = (r: Route) => {
  visit--;
  depth--;
  history.replaceState(history.state, "", href(r));
  dispatchEvent(new HashChangeEvent("hashchange"));
};
addEventListener("hashchange", () => void depth++);
/** Returns to wherever the person came from, or to the calendar after a fresh start. */
export function back() {
  if (depth > 0) history.back();
  else go(phone ? { page: "today" } : lastView);
}
/** The calendar place last shown, so other pages know which day is in view. */
export let lastView: { page: View; date: string } = { page: "week", date: today() };
export const setLastView = (v: typeof lastView) => void (lastView = v);
/** Scroll positions by address, restored when a page is shown again. */
export const scrolls = new Map<string, number>();

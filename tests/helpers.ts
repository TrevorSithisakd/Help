import { expect, test as base, type BrowserContext, type Locator, type Page } from "@playwright/test";
import type { Goal, Item } from "../src/data/types";
import { GOALS, ITEMS, NOW } from "./sample";

export { expect, GOALS, ITEMS, NOW };
export type Help = typeof import("../src/checks");
declare global { interface Window { help: Help } }

export const test = base;
/** Starts the app with "now" held still. Pages in one context share a saved planner, as after a restart. */
export async function start(context: BrowserContext, hash = "", at = NOW) {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.clock.setFixedTime(new Date(at));
  await page.goto("/" + hash);
  await page.locator(".toolbar").waitFor();
  Object.assign(page, { errors });
  return page;
}
export async function sample(context: BrowserContext, hash = "", goals: Partial<Goal>[] = GOALS, items: Partial<Item>[] = ITEMS) {
  const page = await start(context, hash);
  await page.evaluate(([g, i]) => window.help.seed(g, i), [goals, items] as const);
  return page;
}
export async function restart(page: Page, hash = "", at = NOW) {
  const context = page.context();
  await page.evaluate(() => window.help.store.flush());
  await page.close();
  return start(context, hash, at);
}
export const records = (page: Page) => page.evaluate(() => window.help.dump());
export const item = (page: Page, id: string) => page.evaluate((id) => window.help.store.items.get(id)!, id);
export const items = (page: Page) => page.evaluate(() => [...window.help.store.items.values()].filter((i) => !i.deleted));
export const block = (page: Page, id: string) => page.locator(`[data-block="${id}"]`);
export const row = (page: Page, id: string) => page.locator(`[data-row="${id}"]`);
export const goTo = async (page: Page, hash: string) => {
  await page.evaluate((h) => void (location.hash = h), hash);
  await page.waitForTimeout(60);
};
export const titles = (l: Locator) => l.locator("b").allInnerTexts();

/** The screen position of a time in a day's column, scrolled into view first. */
export async function spot(page: Page, day: string, mins: number) {
  return page.evaluate(([day, mins]) => {
    const col = document.querySelector(`[data-col="${day}"]`)!, box = document.querySelector("[data-hours]")!;
    let r = col.getBoundingClientRect();
    const h = box.getBoundingClientRect();
    let y = r.top + (mins / 1440) * r.height;
    if (y < h.top + 60 || y > h.bottom - 60) {
      box.scrollTop += y - (h.top + h.height / 2);
      r = col.getBoundingClientRect();
      y = r.top + (mins / 1440) * r.height;
    }
    return { x: r.left + r.width / 2, y };
  }, [day, mins] as const);
}
export async function dragTo(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}
export const middle = async (l: Locator) => {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, ...{ w: b.width, h: b.height, top: b.y, left: b.x } };
};

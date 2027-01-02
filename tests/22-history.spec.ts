import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, goTo, item, sample, test } from "./helpers";
import { PHONE } from "./world";

/** "Now" is Wednesday 6 January 2027, 12:40 pm. */
const day = (n: number) => new Date(Date.UTC(2027, 0, 6) + n * 864e5).toISOString().slice(0, 10);
/** A task that came up `n` times until today, without the times in `missed`, counted back from today's. */
const series = (id: string, title: string, goal: string | null, every: number, n: number, missed: number[]) =>
  Array.from({ length: n }, (_, k) => ({ id: k ? `${id}~${k}` : id, title, goal, date: day((k + 1 - n) * every), repeat: { freq: "day" as const, every }, next: k < n - 1 ? `${id}~${k + 1}` : null, done: k < n - 1 && !missed.includes(n - 1 - k) }));
const LIST = [...series("hang", "Hangboard", "climb", 2, 20, [3, 7, 8, 12]), ...series("walk", "Walk", null, 1, 5, [1, 2, 3]), { id: "once", title: "Once", date: "2027-01-05" }, ...series("new", "Started today", null, 1, 1, [])];
const past = (page: Page) => page.getByRole("region", { name: "History" }), list = (page: Page) => page.getByRole("region", { name: "Repeating Tasks" });
const on = (page: Page, name: string) => past(page).getByRole("button", { name });
const scan = async (page: Page) => expect((await new AxeBuilder({ page: page as never }).analyze()).violations.map((v) => `${v.id} ${v.nodes[0].html}`)).toEqual([]);

test("Y1 A repeating task shows the days it was done and missed, and a missed day can be ticked after all", async ({ context }) => {
  const page = await sample(context, "#/item/hang~19", undefined, LIST);
  await expect(past(page)).toContainText("8 of the last 12");
  await expect(past(page)).toContainText("7 Dec to now");
  await expect(on(page, "Thursday 31 December, missed")).toHaveAttribute("aria-pressed", "false");
  await expect(on(page, "Monday 4 January, done")).toHaveAttribute("aria-pressed", "true");
  await expect(on(page, "Wednesday 6 January, still to do")).toBeVisible();
  // A day on which it didn't come up can't be pressed.
  await expect(on(page, "Tuesday 5 January")).toHaveCount(0);
  await on(page, "Thursday 31 December, missed").click();
  await expect(past(page)).toContainText("9 of the last 12");
  expect(await item(page, "hang~16")).toMatchObject({ done: true });
  await page.keyboard.press("Control+z");
  await expect(past(page)).toContainText("8 of the last 12");
  // Ticking today's counts at once.
  await on(page, "Wednesday 6 January, still to do").click();
  await expect(past(page)).toContainText("9 of the last 12");
  expect(await item(page, "hang~19")).toMatchObject({ done: true });
  await expect(on(page, "Later weeks")).toBeDisabled();
  await on(page, "Earlier weeks").click();
  await expect(past(page)).toContainText("2 Nov to 6 Dec");
  await expect(on(page, "Earlier weeks")).toBeDisabled();
  await on(page, "Later weeks").click();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await scan(page);
    await past(page).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/history-${colorScheme}.png` });
  }
  // Opened from an older day it says the same. The message from before must not keep this page on the screen under the next. A task that doesn't repeat has no history.
  await goTo(page, "#/item/hang~3");
  await expect(past(page)).toContainText("7 Dec to now");
  await goTo(page, "#/item/once");
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Once");
  await expect(past(page)).toHaveCount(0);
});

test("Y2 Skipping late days keeps them missed, a moved one counts by what came of it, and a deleted one doesn't count", async ({ context }) => {
  // Run came up on Tuesday and comes again on Thursday, so Tuesday's can move to today.
  const page = await sample(context, "#/item/walk~4", undefined, [...LIST, { id: "run", title: "Run", date: "2027-01-05", repeat: { freq: "day", every: 2 } }]);
  await expect(past(page)).toContainText("1 of the last 4");
  await goTo(page, "#/day");
  await page.evaluate(() => window.help.startSettling());
  const box = page.getByRole("dialog", { name: /overdue/ }), press = (id: string, name: string) => box.locator(`[data-settle^="${id}"]`).getByRole("button", { name, exact: true }).click();
  await press("walk", "Skip All");
  await press("run", "Today");
  await box.getByRole("button", { name: "Close" }).click();
  await goTo(page, "#/item/walk~4");
  await expect(past(page)).toContainText("1 of the last 4");
  // One that was done but never ticked can still be ticked, and doesn't come back anywhere.
  await on(page, "Tuesday 5 January, missed").click();
  await expect(past(page)).toContainText("2 of the last 4");
  expect(await item(page, "walk~3")).toMatchObject({ done: true, deleted: true });
  await goTo(page, "#/day/2027-01-05");
  await expect(page.locator('[data-row="walk~3"]')).toHaveCount(0);
  // Deleted, as a holiday might be.
  await page.evaluate(() => window.help.store.save([{ tbl: "items", id: "walk", set: { deleted: true, skip: ["2027-01-02"] } } as never]));
  await goTo(page, "#/item/walk~4");
  await expect(past(page)).toContainText("1 of the last 3");
  await expect(past(page).locator(".day-skipped")).toHaveText("2");
  // Moved to today: still open, and done once its copy is.
  const now = () => page.evaluate(() => window.help.timesOf("run").map((t) => `${t.date.slice(8)} ${t.state}`).at(-1));
  expect(await now()).toBe("05 open");
  await page.evaluate(() => window.help.store.save([{ tbl: "items", id: "run-moved", set: { done: true } } as never]));
  expect(await now()).toBe("05 done");
});

test("Y3 Check-Ins lists every repeating task, on the phone too", async ({ browser }) => {
  for (const kind of ["pc", "phone"] as const) {
    const context = await browser.newContext({ ...(kind === "phone" ? PHONE : {}), timezoneId: "Australia/Sydney", locale: "en-AU" });
    const page = await sample(context, "#/check", undefined, LIST);
    // One that has only just started has nothing to show yet.
    await expect(list(page).getByRole("link")).toHaveCount(2);
    await expect(list(page).getByRole("link", { name: /Hangboard/ })).toContainText("5 of the last 7");
    await expect(list(page).getByRole("link", { name: /Hangboard/ }).locator(".dots i")).toHaveCount(7);
    await expect(list(page).getByRole("link", { name: /Walk/ })).toContainText("1 of the last 4");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await scan(page);
    await list(page).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/habits-${kind}.png` });
    await list(page).getByRole("link", { name: /Hangboard/ }).click();
    await expect(past(page)).toContainText("8 of the last 12");
    const b = (await on(page, "Monday 4 January, done").boundingBox())!;
    expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(kind === "phone" ? 40 : 24);
    await scan(page);
    await context.close();
  }
  // Without a repeating task there is no empty list.
  const none = await browser.newContext({ timezoneId: "Australia/Sydney", locale: "en-AU" }), page = await sample(none, "#/check", undefined, [{ id: "once", title: "Once", date: "2027-01-05" }]);
  await expect(page.getByRole("heading", { name: "Check-Ins" })).toBeVisible();
  await expect(list(page)).toHaveCount(0);
  await none.close();
});

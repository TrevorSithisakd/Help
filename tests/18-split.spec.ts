import type { Page } from "@playwright/test";
import type { Item } from "../src/data/types";
import { expect, GOALS, sample, test } from "./helpers";

const BIG: Partial<Item> = { id: "big", title: "Write the essay", goal: "app", date: "2027-01-06", start: 600, mins: 185, notes: "<p>Use three sources</p>", doneWhen: "Handed in", importance: "high", energy: "high", subtasks: [{ id: "s", title: "Outline", done: false }], links: [{ id: "l", url: "https://example.com/", title: "Brief" }] };
const parts = (page: Page) => page.evaluate(() => [...window.help.store.items.values()].filter((i) => i.part && !i.deleted).map((i) => ({ id: i.id, title: i.title, goal: i.goal, date: i.date, start: i.start, mins: i.mins, notes: i.notes, importance: i.importance, done: i.done })));
const row = (page: Page, n: number) => page.getByRole("region", { name: "Parts" }).getByRole("listitem").nth(n - 1);

test("K1 A big task splits into parts that each have their own place", async ({ context }) => {
  const page = await sample(context, "#/item/big", GOALS, [BIG]);
  await page.getByRole("button", { name: "Split" }).click();
  await expect(page.getByRole("dialog", { name: "Split into parts" }).getByRole("button")).toHaveText(["2 partsabout 1 hr 30 min", "3 partsabout 1 hr", "4 partsabout 45 min", "5 partsabout 35 min", "6 partsabout 30 min", "8 partsabout 20 min"]);
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/split-menu.png" });
  await page.getByRole("button", { name: "3 parts" }).click();
  expect(await parts(page)).toMatchObject([
    { id: "big", date: "2027-01-06", start: 600, mins: 65 },
    { title: "Write the essay", goal: "app", date: null, mins: 60, importance: "high", notes: "" },
    { title: "Write the essay", goal: "app", date: null, mins: 60, importance: "high", notes: "" },
  ]);
  expect((await parts(page)).reduce((n, p) => n + p.mins, 0)).toBe(185);
  const side = page.getByRole("region", { name: "Unscheduled" });
  await expect(side.getByRole("link", { name: /Write the essay/ })).toHaveCount(2);
  await expect(side).toContainText("Part 2 of 3");
  await expect(page.getByLabel("Repeat")).toHaveCount(0);

  // Each part gets its own day and time here, and they are numbered in the order they come.
  await row(page, 2).getByLabel("Date of part 2").fill("2027-01-08");
  await row(page, 2).getByLabel("Time of part 2").fill("2pm");
  await page.keyboard.press("Tab");
  await row(page, 3).getByLabel("Date of part 3").fill("2027-01-05");
  await page.keyboard.press("Tab");
  await expect(row(page, 2)).toHaveAttribute("aria-current", "true");
  await page.screenshot({ path: "test-results/split-pc.png" });
  await page.evaluate(() => void (location.hash = "#/week"));
  await expect(page.locator(".block, .chip").filter({ hasText: "Write the essay" })).toHaveCount(3);

  // One undo step takes the whole split back.
  await page.evaluate(() => { const s = window.help.store; while ([...s.items.values()].some((i) => !i.deleted && i.id !== "big")) s.undo(); });
  expect(await page.evaluate(() => window.help.store.items.get("big")!.mins)).toBe(185);
});

test("K2 The parts stay one task: the name, goal and notes are shared, and each is done on its own", async ({ context }) => {
  const page = await sample(context, "#/item/big", GOALS, [BIG]);
  await page.getByRole("button", { name: "Split" }).click();
  await page.getByRole("button", { name: "2 parts" }).click();
  await row(page, 2).getByRole("link", { name: "Part 2" }).click();
  await expect(page.getByText("Use three sources")).toBeVisible();
  await expect(page.getByLabel("Done when")).toHaveValue("Handed in");
  await expect(page.getByLabel("Link title")).toHaveValue("Brief");
  await page.getByRole("textbox", { name: "Title", exact: true }).fill("Write the report");
  await page.getByRole("checkbox", { name: "Complete Outline" }).check();
  await expect.poll(async () => (await parts(page)).map((p) => p.title)).toEqual(["Write the report", "Write the report"]);
  expect(await page.evaluate(() => window.help.store.items.get("big")!.subtasks[0].done)).toBe(true);
  await page.getByRole("button", { name: "Mark Part Done" }).click();
  expect((await parts(page)).map((p) => p.done)).toEqual([false, true]);
  await expect(page.getByRole("region", { name: "Parts" })).toContainText("1 of 2 done, 3 hr 5 min in all");

  // Deleting the first part hands the notes to the next one.
  await page.getByRole("button", { name: "Add Part" }).click();
  await expect(row(page, 3)).toBeVisible();
  await page.evaluate(() => void (location.hash = "#/item/big"));
  await page.getByRole("button", { name: "Delete Task" }).click();
  await page.getByRole("button", { name: "This Part" }).click();
  const left = await parts(page);
  expect(left).toHaveLength(2);
  expect(left.filter((p) => p.notes.includes("three sources"))).toHaveLength(1);
  for (const p of left) {
    await page.evaluate((id) => void (location.hash = `#/item/${id}`), p.id);
    await expect(page.getByText("Use three sources")).toBeVisible();
  }

  // Or all of it goes at once, and comes back at once.
  await page.getByRole("button", { name: "Delete Task" }).click();
  await page.getByRole("button", { name: "Whole Task" }).click();
  expect(await parts(page)).toHaveLength(0);
  await page.evaluate(() => window.help.store.undo());
  expect(await parts(page)).toHaveLength(2);
});

test("K3 The phone splits a task too", async ({ browser }) => {
  const phone = await sample(await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, colorScheme: "dark", userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 9) Chrome/140.0.0.0 Mobile", timezoneId: "Australia/Sydney", locale: "en-AU" }), "#/item/big", GOALS, [BIG]);
  await phone.getByRole("button", { name: "Split" }).tap();
  await phone.getByRole("button", { name: "3 parts" }).tap();
  await row(phone, 2).getByLabel("Date of part 2").tap();
  await phone.getByRole("button", { name: "Tomorrow" }).tap();
  await expect.poll(async () => (await parts(phone)).map((p) => p.date)).toEqual(["2027-01-06", "2027-01-07", null]);
  expect(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await phone.getByRole("region", { name: "Parts" }).scrollIntoViewIfNeeded();
  await phone.screenshot({ path: "test-results/split-phone.png" });
});

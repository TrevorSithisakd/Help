import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, item, items, restart, row, sample, test } from "./helpers";

/** "Now" is Wednesday 6 January 2027, 12:40 pm. */
const LATE = [
  { id: "bill", title: "Phone bill", date: "2027-01-05", start: 960 },
  { id: "call", title: "Call the bank", date: "2027-01-04", start: 540, goal: "app" },
  { id: "form", title: "Send the form", date: "2027-01-03" },
  { id: "fix", title: "Fix the gate", date: "2026-12-20" },
  { id: "old", title: "Sort the photos", date: "2027-01-02", moved: 3 },
  { id: "tea", title: "Event gone by", kind: "event" as const, date: "2027-01-04", start: 540 },
  { id: "week", title: "Weekly review", date: "2027-01-04", start: 1020, repeat: { freq: "week" as const, every: 1 } },
  ...[3, 4, 5, 6].map((d, k) => ({ id: k ? `walk~${k}` : "walk", title: "Walk", date: `2027-01-0${d}`, repeat: { freq: "day" as const, every: 1 }, next: k === 3 ? null : `walk~${k + 1}` })),
];
const begin = (page: Page) => page.evaluate(() => window.help.startSettling());
const box = (page: Page) => page.getByRole("dialog", { name: /overdue/ });
const line = (page: Page, id: string) => box(page).locator(`[data-settle="${id}"]`);
const press = (page: Page, id: string, name: string) => line(page, id).getByRole("button", { name, exact: true }).click();
const PHONE = { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36", timezoneId: "Australia/Sydney", locale: "en-AU" };

test("O1 Each overdue task is dealt with in one press, and each can be undone", async ({ context }) => {
  const page = await sample(context, "#/day", undefined, LATE);
  await begin(page);
  await expect(box(page).getByRole("heading")).toHaveText("9 overdue tasks");
  await page.waitForTimeout(250);
  await page.screenshot({ path: "test-results/settle-pc.png" });
  await press(page, "bill", "Done");
  expect(await item(page, "bill")).toMatchObject({ done: true });
  // Its time has passed today, so it comes back without one. On a later day it keeps it.
  await press(page, "call", "Today");
  expect(await item(page, "call")).toMatchObject({ date: "2027-01-06", start: null, moved: 1, goal: "app" });
  await box(page).getByRole("button", { name: "Undo" }).click();
  expect(await item(page, "call")).toMatchObject({ date: "2027-01-04", start: 540 });
  await press(page, "call", "Pick a Day");
  await page.screenshot({ path: "test-results/settle-pick.png" });
  await expect(line(page, "call").getByRole("button", { name: "Tuesday 5 January" })).toBeDisabled();
  await line(page, "call").getByRole("button", { name: "Friday 8 January" }).click();
  expect(await item(page, "call")).toMatchObject({ date: "2027-01-08", start: 540, moved: 1 });
  await expect(box(page).getByRole("status")).toHaveText("“Call the bank” moved to Fri 8 Jan");
  await press(page, "form", "Unscheduled");
  expect(await item(page, "form")).toMatchObject({ date: null, done: false, deleted: false });
  expect((await item(page, "form")).moved ?? null).toBe(null);
  // Only the one that keeps moving is questioned.
  await expect(box(page).getByText("Does it still matter?")).toHaveCount(1);
  await expect(line(page, "old")).toContainText("You’ve moved this 3 times");
  await press(page, "old", "Delete");
  expect((await item(page, "old")).deleted).toBe(true);
  await page.keyboard.press("Control+z");
  expect((await item(page, "old")).deleted).toBe(false);
  await press(page, "old", "Today");
  expect((await item(page, "old")).moved).toBe(4);
  // What is left stays as it is.
  const before = await items(page);
  await box(page).getByRole("button", { name: "Close" }).click();
  await expect(box(page)).toHaveCount(0);
  expect(await items(page)).toEqual(before);
  await expect(row(page, "fix")).toBeVisible();
  // Dragging an overdue task or changing its date counts too. Moving one that isn't late doesn't.
  await page.evaluate(() => void (location.hash = "#/item/fix"));
  await page.getByLabel("Date", { exact: true }).fill("2027-01-09");
  await page.getByLabel("Date", { exact: true }).fill("2027-01-10");
  expect(await item(page, "fix")).toMatchObject({ date: "2027-01-10", moved: 1 });
  expect(await page.evaluate(() => window.help.replayed().then((r) => r.items))).toEqual((await page.evaluate(() => window.help.dump())).items);
});

test("O2 Missed days of a repeating task are one line, and the series goes on", async ({ context }) => {
  const page = await sample(context, "#/day", undefined, LATE);
  await begin(page);
  await expect(line(page, "walk~2")).toContainText("Missed 3 times");
  // Today's walk is already there, so moving a missed one to today isn't offered.
  await expect(line(page, "walk~2").getByRole("button")).toHaveText(["All Done", "Skip All"]);
  await press(page, "walk~2", "Skip All");
  const walks = (await items(page)).filter((i) => i.title === "Walk");
  expect(walks.map((i) => i.date)).toEqual(["2027-01-06"]);
  await box(page).getByRole("button", { name: "Undo" }).click();
  await press(page, "walk~2", "All Done");
  expect((await items(page)).filter((i) => i.title === "Walk" && i.done)).toHaveLength(3);
  // A weekly task done late still comes back on its own weekday.
  await expect(line(page, "week").getByRole("button")).toHaveText(["Done", "Today", "Pick a Day", "Skip"]);
  await press(page, "week", "Today");
  const moved = (await items(page)).filter((i) => i.title === "Weekly review");
  expect(moved).toHaveLength(1);
  expect(moved[0]).toMatchObject({ date: "2027-01-06", start: 1020, repeat: null });
  await box(page).getByRole("button", { name: "Undo" }).click();
  expect((await items(page)).filter((i) => i.title === "Weekly review").map((i) => i.date)).toEqual(["2027-01-04"]);
  await press(page, "week", "Today");
  const later = await restart(page, "", "2027-01-11T09:00:00+11:00");
  const all = (await items(later)).filter((i) => i.title === "Weekly review");
  expect(all.map((i) => i.date).sort()).toEqual(["2027-01-06", "2027-01-11"]);
  expect((await items(later)).filter((i) => i.title === "Walk" && i.date === "2027-01-11")).toHaveLength(1);
});

test("O3 It asks once a day, in the morning, and never in the middle of something", async ({ context }) => {
  let page = await sample(context, "", undefined, LATE);
  await begin(page);
  await expect(box(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(box(page)).toHaveCount(0);
  const wake = () => page.evaluate(() => void dispatchEvent(new Event("focus")));
  await wake();
  await page.waitForTimeout(150);
  await expect(box(page)).toHaveCount(0);
  page = await restart(page);
  await begin(page);
  await page.waitForTimeout(150);
  await expect(box(page)).toHaveCount(0);
  // It can be opened by hand at any time.
  await page.evaluate(() => void (location.hash = "#/day"));
  await page.getByRole("region", { name: "Overdue" }).getByRole("button", { name: "Settle" }).click();
  await expect(box(page)).toBeVisible();
  await page.keyboard.press("Escape");
  // Past midnight is still the evening before.
  page = await restart(page, "", "2027-01-07T00:30:00+11:00");
  await begin(page);
  await page.waitForTimeout(150);
  await expect(box(page)).toHaveCount(0);
  // Not over an open card, and not while typing.
  await page.clock.setFixedTime(new Date("2027-01-07T08:00:00+11:00"));
  await page.evaluate(() => void (location.hash = "#/item/fix"));
  await wake();
  await page.waitForTimeout(150);
  await expect(box(page)).toHaveCount(0);
  await page.evaluate(() => void (location.hash = "#/week"));
  await expect(box(page)).toBeVisible();
  // When another device has dealt with everything, it goes away by itself.
  await page.evaluate(() => window.help.store.save([...window.help.store.items.values()].filter((i) => i.date && i.date < "2027-01-07").map((i) => ({ tbl: "items", id: i.id, set: { done: true } }))));
  await expect(box(page)).toHaveCount(0);
  // With nothing overdue it stays away.
  page = await restart(page, "", "2027-01-07T09:00:00+11:00");
  await begin(page);
  await page.waitForTimeout(150);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("O4 It works with the keyboard, on the phone, in the dark and with large text", async ({ browser, context }) => {
  const pc = await sample(context, "#/day", undefined, LATE);
  await begin(pc);
  await expect(box(pc)).toBeVisible();
  for (let k = 0; k < 40; k++) {
    await pc.keyboard.press("Tab");
    expect(await pc.evaluate(() => !!document.activeElement?.closest(".settle"))).toBe(true);
  }
  await line(pc, "fix").getByRole("button", { name: "Done" }).focus();
  await pc.keyboard.press("Enter");
  expect((await item(pc, "fix")).done).toBe(true);
  expect(await pc.evaluate(() => !!document.activeElement?.closest(".settle"))).toBe(true);
  expect((await new AxeBuilder({ page: pc as never }).analyze()).violations.map((v) => v.id)).toEqual([]);

  for (const [name, scheme, size] of [["light", "light", "default"], ["dark", "dark", "larger"]] as const) {
    const page = await sample(await browser.newContext({ ...PHONE, colorScheme: scheme }), "#/today", undefined, LATE);
    await page.evaluate((textSize) => window.help.store.save([{ tbl: "settings", id: "me", set: { textSize } }]), size);
    await begin(page);
    await expect(box(page)).toBeVisible();
    await page.waitForTimeout(350);
    await page.screenshot({ path: `test-results/settle-phone-${name}.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect((await new AxeBuilder({ page: page as never }).analyze()).violations.map((v) => v.id)).toEqual([]);
    for (const b of await box(page).getByRole("button").all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(28);
    await line(page, "call").getByRole("button", { name: "Pick a Day" }).tap();
    await page.screenshot({ path: `test-results/settle-phone-pick-${name}.png` });
    expect(await page.evaluate(() => { const ul = document.querySelector(".settle ul")!; return ul.scrollWidth <= ul.clientWidth; })).toBe(true);
    await line(page, "call").getByRole("button", { name: "Tomorrow", exact: true }).tap();
    expect(await item(page, "call")).toMatchObject({ date: "2027-01-07" });
    await box(page).getByRole("button", { name: "Close" }).tap();
    await page.screenshot({ path: `test-results/settle-today-${name}.png` });
  }
});

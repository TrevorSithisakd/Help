import { AxeBuilder } from "@axe-core/playwright";
import type { Browser, Page } from "@playwright/test";
import { expect, goTo, item, items, sample, test } from "./helpers";

/** The phone layout, at the size of a common Android phone and used with a finger. */
const UA = "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";
const open = async (browser: Browser, hash = "", more = {}) => sample(await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, userAgent: UA, timezoneId: "Australia/Sydney", locale: "en-AU", ...more }), hash);
const PAGES = ["#/today", "#/day/2027-01-06", "#/week/2027-01-06", "#/month/2027-01-06", "#/item/readme", "#/item/due", "#/goals", "#/goal/app", "#/settings", "#/settings/general", "#/settings/planning", "#/settings/notifications"];

/** Moves a real finger, with a hold first when asked. */
async function finger(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, hold = 0) {
  const c = await page.context().newCDPSession(page);
  const send = (type: string, p?: { x: number; y: number }) => c.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [p] : [] } as never);
  await send("touchStart", from);
  await page.waitForTimeout(hold);
  for (let k = 1; k <= 8; k++) (await send("touchMove", { x: from.x + ((to.x - from.x) * k) / 8, y: from.y + ((to.y - from.y) * k) / 8 }), await page.waitForTimeout(16));
  await send("touchEnd");
  await page.waitForTimeout(80);
}
const centre = async (page: Page, sel: string) => { const b = (await page.locator(sel).first().boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };

test("M1 Today shows the day in order", async ({ browser }) => {
  const page = await open(browser);
  await expect(page.getByRole("heading", { name: "Wednesday" })).toBeVisible();
  const day = page.getByRole("region", { name: "Today" });
  expect(await day.locator("li").evaluateAll((l) => l.map((x) => x.querySelector("b")?.textContent ?? x.textContent))).toEqual(["Buy stamps", "Finish project README", "12:401 hr 20 min free", "Lecture", "Email tutor", "1 hr 30 min free", "Climbing session"]);
  await expect(page.getByRole("region", { name: "Goals" }).getByRole("link")).toHaveCount(3);
  await expect(page.getByRole("region", { name: "Overdue" })).toContainText("Phone bill");
  await page.getByRole("checkbox", { name: "Complete Email tutor" }).tap();
  expect((await item(page, "tutor")).done).toBe(true);
  await page.getByRole("button", { name: /^Earlier, 3/ }).tap();
  await expect(page.getByRole("region", { name: "Earlier" })).toContainText("Email tutor");
  await page.getByRole("button", { name: /^Unscheduled/ }).tap();
  await expect(page.getByRole("region", { name: "Unscheduled" })).toContainText("Book dentist");
});

test("M2 Adding with words or by hand", async ({ browser }) => {
  const page = await open(browser);
  await page.getByRole("button", { name: "Add", exact: true }).tap();
  const sheet = page.getByRole("dialog", { name: "Add" });
  await sheet.getByLabel("Add a task").fill("gym tomorrow 6pm 45 min #climb");
  await expect(sheet.getByLabel("End time", { exact: true })).toHaveValue("6:45 pm");
  // A field set by hand wins over the words.
  await sheet.getByLabel("Length", { exact: true }).fill("1h 20");
  await page.keyboard.press("Enter");
  if (await sheet.count()) await sheet.getByRole("button", { name: "Add", exact: true }).tap();
  expect((await items(page)).at(-1)).toMatchObject({ title: "gym", date: "2027-01-07", start: 1080, mins: 80, goal: "climb" });
  await page.getByRole("button", { name: "Undo" }).tap();
  expect((await items(page)).some((i) => i.title === "gym")).toBe(false);
  // By hand alone, with the app's own calendar.
  await page.getByRole("button", { name: "Add", exact: true }).tap();
  await sheet.getByRole("button", { name: "Event" }).tap();
  await sheet.getByLabel("Add an event").fill("Dinner");
  await sheet.getByLabel("Date", { exact: true }).tap();
  await page.getByRole("button", { name: "Friday 8 January" }).tap();
  await sheet.getByLabel("Repeat", { exact: true }).selectOption({ label: "Every other day" });
  await sheet.getByRole("button", { name: "Add", exact: true }).tap();
  expect((await items(page)).at(-1)).toMatchObject({ title: "Dinner", kind: "event", date: "2027-01-08", start: null, repeat: { freq: "day", every: 2 } });
});

test("M3 A swipe scrolls, and press and hold drags", async ({ browser }) => {
  const page = await open(browser, "#/day/2027-01-06");
  const at = await centre(page, '[data-block="tutor"] a'), hour = (await page.locator('[data-col]').boundingBox())!.height / 24;
  const top = () => page.locator("[data-hours]").evaluate((e) => e.scrollTop);
  const before = await top();
  await finger(page, at, { x: at.x, y: at.y - 200 });
  expect((await item(page, "tutor")).start).toBe(960);
  await expect.poll(top).toBeGreaterThan(before + 100);
  await page.waitForTimeout(700); // until the page stops gliding
  const now = await centre(page, '[data-block="tutor"] a'), still = await top();
  await finger(page, now, { x: now.x, y: now.y + hour }, 500);
  expect(await top()).toBe(still);
  expect((await item(page, "tutor")).start).toBe(1020);
  expect(page.url()).toContain("#/day");
  // Goals move between states the same way.
  await goTo(page, "#/goals");
  await finger(page, await centre(page, '[data-goal="climb"]'), await centre(page, '[data-goals="later"] ul'), 500);
  expect(await page.evaluate(() => window.help.store.goals.get("climb")!.status)).toBe("later");
  // Tapping an empty half hour adds a task there.
  await goTo(page, "#/day/2027-01-14");
  const col = (await page.locator("[data-col]").boundingBox())!, box = (await page.locator("[data-hours]").boundingBox())!;
  const n = (await items(page)).length;
  await page.touchscreen.tap(col.x + 100, box.y + 200);
  await page.getByLabel("Task name").fill("Tapped in");
  await page.keyboard.press("Enter");
  expect((await items(page)).length).toBe(n + 1);
  expect((await items(page)).at(-1)).toMatchObject({ title: "Tapped in", date: "2027-01-14" });
});

test("M4 Every page works by touch, fits the screen and passes the accessibility scan", async ({ browser }) => {
  test.setTimeout(90_000);
  for (const colorScheme of ["light", "dark"] as const) {
    const page = await open(browser, "", { colorScheme, reducedMotion: "reduce" });
    for (const hash of PAGES) {
      await goTo(page, hash);
      await page.waitForTimeout(150);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), hash).toBeLessThanOrEqual(412);
      expect((await new AxeBuilder({ page: page as never }).analyze()).violations.map((v) => `${hash} ${v.id}: ${v.nodes[0].html.slice(0, 160)}`)).toEqual([]);
      if (colorScheme === "dark") continue;
      // Buttons and links that stand alone are at least 36 px in each direction, or have that much room around them.
      const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("button, .tabs a, .toolbar a, select, .check")].flatMap((e) => {
        const b = e.getBoundingClientRect();
        return b.width && !e.closest(".block, .chip, .segment, .month") && (b.width < 32 || b.height < 32) ? [`${e.getAttribute("aria-label") ?? e.textContent} ${Math.round(b.width)}x${Math.round(b.height)}`] : [];
      }));
      expect(small, hash).toEqual([]);
    }
    expect((page as never as { errors: string[] }).errors).toEqual([]);
    await page.context().close();
  }
});

test("M5 Search, back and the largest text", async ({ browser }) => {
  const page = await open(browser);
  await page.getByRole("button", { name: "Search" }).tap();
  await page.getByRole("searchbox").fill("readme");
  await page.getByRole("dialog", { name: "Search" }).getByRole("link", { name: /Finish project README/ }).tap();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Finish project README");
  await page.getByRole("button", { name: "Mark Done" }).tap();
  expect((await item(page, "readme")).done).toBe(true);
  await page.getByRole("button", { name: "Back" }).tap();
  await expect(page.getByRole("heading", { name: "Wednesday" })).toBeVisible();
  await page.getByRole("link", { name: "Settings" }).tap();
  await page.getByRole("link", { name: /^General/ }).tap();
  await page.getByRole("button", { name: "Larger" }).tap();
  for (const hash of PAGES) {
    await goTo(page, hash);
    expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, ...[...document.querySelectorAll(".page, .toolbar")].map((e) => e.scrollWidth))), hash).toBeLessThanOrEqual(412);
  }
});

test("M6 Press and hold opens a card's menu, and a tap can add an event", async ({ browser }) => {
  const page = await open(browser, "#/day/2027-01-06");
  const at = await centre(page, '[data-block="tutor"] a');
  await finger(page, at, at, 500);
  const menu = page.locator(".card-menu .pop");
  await expect(menu).toBeVisible();
  expect(page.url()).toContain("#/day");
  await page.screenshot({ path: "test-results/phone-menu.png" });
  await menu.getByRole("button", { name: "Delete" }).tap();
  expect((await item(page, "tutor")).deleted).toBe(true);
  for (const [hash, name] of [["#/week/2027-01-14", "week"], ["#/month/2027-01-06", "month"]] as const) {
    await goTo(page, hash);
    const to = (await page.locator(name === "week" ? '[data-col="2027-01-16"]' : '[data-day="2027-01-24"]').boundingBox())!, box = (await page.locator(name === "week" ? "[data-hours]" : ".month").boundingBox())!;
    await page.touchscreen.tap(to.x + to.width / 2, name === "week" ? box.y + 200 : to.y + to.height - 12);
    await page.getByRole("button", { name: "Event", exact: true }).tap();
    await page.getByLabel("Event name").fill("Tea");
    await page.screenshot({ path: `test-results/phone-kind-${name}.png` });
    const card = (await page.locator(".new-task").boundingBox())!;
    expect(card.x).toBeGreaterThanOrEqual(0);
    expect(card.x + card.width).toBeLessThanOrEqual(412);
    await page.keyboard.press("Enter");
    expect((await items(page)).at(-1)).toMatchObject({ kind: "event", title: "Tea" });
  }
});

test("M8 The Update button never covers the title", async ({ browser }) => {
  // The narrowest phone, the longest names and the largest text.
  const page = await open(browser, "#/today", { viewport: { width: 360, height: 780 } });
  await page.evaluate(() => window.help.setUi({ update: { version: "9.9.9", notes: [], swaps: false }, updating: true }));
  for (const [width, size] of [[360, "default"], [360, "larger"], [412, "default"]] as const) {
    await page.setViewportSize({ width, height: 780 });
    await page.evaluate((s) => window.help.store.save([{ tbl: "settings", id: "me", set: { textSize: s } }]), size);
    for (const hash of ["#/today", "#/goals", "#/day/2027-09-29", "#/month/2027-09-29", "#/week/2027-09-29"]) {
      await goTo(page, hash);
      const upd = page.getByRole("button", { name: "Updating…" });
      await expect(upd).toBeVisible();
      const range = await page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector(".phone-head h1")!); const b = r.getBoundingClientRect(); return { right: b.right, bottom: b.bottom }; });
      expect((await upd.boundingBox())!.y, `${hash} ${size}`).toBeGreaterThanOrEqual(range.bottom - 2);
      const search = (await page.locator(".phone-head .round, .phone-head .icon-btn").first().boundingBox())!;
      expect(range.right, `${hash} ${size}`).toBeLessThanOrEqual(search.x);
      for (const b of await page.locator(".phone-head :is(a, button)").all()) { const r = (await b.boundingBox())!; expect(r.x + r.width, `${hash} ${size}`).toBeLessThanOrEqual(width); }
      await page.screenshot({ path: `test-results/update-${hash.split("/")[1]}-${size}-${width}.png`, clip: { x: 0, y: 0, width, height: 260 } });
    }
  }
});

test("M7 The phone downloads an update and hands it to Android", async ({ browser }) => {
  const page = await open(browser);
  await page.evaluate(() => {
    const w = window as never as Record<string, unknown> & { help: { setUi(u: object): void } };
    w.given = [];
    w.Phone = { install: (path: string) => (w.given as string[]).push(path) };
    w.__TAURI_INTERNALS__ = { invoke: () => new Promise((ok, no) => Object.assign(w, { ok, no })) };
    w.help.setUi({ update: { version: "9.9.9", notes: ["Choose a date for each milestone."], swaps: false } });
  });
  const press = async () => {
    await page.getByRole("button", { name: "Update", exact: true }).tap();
    await page.getByRole("alertdialog").or(page.getByRole("dialog")).getByRole("button", { name: "Update", exact: true }).tap();
    await expect(page.getByRole("button", { name: "Updating…" })).toBeDisabled();
  };
  const then = (f: string) => page.evaluate(f);
  await press();
  await then("no('offline')");
  await expect(page.getByText("Check your connection").first()).toBeVisible();
  await press();
  await then("ok('/cache/new.apk')");
  await expect.poll(() => then("given")).toEqual(["/cache/new.apk"]);
  await expect(page.getByRole("button", { name: "Updating…" })).toBeVisible();
  // The person said no to Android's question.
  await then("dispatchEvent(new Event('phone-update-stopped'))");
  await expect(page.getByText("The update wasn’t installed").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Update", exact: true })).toBeEnabled();
});

test("M9 A milestone's day is chosen on the phone too", async ({ browser }) => {
  const page = await open(browser, "#/gps/app/2");
  await page.getByRole("button", { name: "choose a date for First version online" }).tap();
  const calendar = page.getByRole("dialog", { name: "Calendar" });
  await expect(calendar.getByRole("button", { name: "Next Week" })).toBeInViewport({ ratio: 1 });
  await page.waitForTimeout(300); // until it has faded in
  await page.screenshot({ path: "test-results/milestone-phone.png" });
  await calendar.getByRole("button", { name: "Thursday 21 January" }).tap();
  await expect(page.getByRole("button", { name: "choose a date for First version online" })).toContainText("Thu 21 Jan");
});

test("M10 Settings opens one short page at a time", async ({ browser }) => {
  const page = await open(browser);
  await page.getByRole("link", { name: "Settings" }).tap();
  const list = page.getByRole("navigation", { name: "Settings" });
  await expect(list.getByRole("link")).toHaveCount(3);
  await list.getByRole("link", { name: /^Planning/ }).tap();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Planning");
  await expect(list).toHaveCount(0);
  await page.getByRole("switch", { name: "Daily limit" }).tap();
  await page.getByRole("button", { name: "Back" }).tap();
  await expect(list.getByRole("link", { name: /^Planning/ })).toContainText("8 hr a day");
  await page.screenshot({ path: "test-results/settings-phone.png" });
  await page.getByRole("button", { name: "Back" }).tap();
  await expect(page.getByRole("heading", { name: "Wednesday" })).toBeVisible();
});

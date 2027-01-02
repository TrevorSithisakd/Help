import { expect, sample, start, test } from "./helpers";

const DAY = "2027-01-06";
const LIST = [
  { id: "a", title: "Essay", date: DAY, start: 840, mins: 120 },
  { id: "b", title: "Stamps", date: DAY, mins: 15 },
  { id: "c", title: "Run", date: DAY, start: 420, mins: 45, done: true },
  { id: "d", title: "Lecture", kind: "event" as const, date: DAY, start: 540, mins: 90 },
  // None of these take up hours today, apart from 30 minutes of the night shift.
  { id: "e", title: "Birthday", kind: "event" as const, date: DAY, mins: 60 },
  { id: "f", title: "Long read", date: "2027-01-05", end: "2027-01-08", mins: 300 },
  { id: "g", title: "Night shift", kind: "event" as const, date: "2027-01-05", start: 1380, mins: 90 },
  { id: "h", title: "Gone", date: DAY, start: 600, mins: 400, deleted: true },
  { id: "i", title: "Some day", date: null, mins: 400 },
];

test("H1 The Day view adds up the day and warns over the limit, without stopping anything", async ({ context }) => {
  const page = await sample(context, "#/day", undefined, LIST);
  const load = page.locator(".day-list .load");
  await expect(load).toHaveText("5 hr planned");
  await page.evaluate(() => void (location.hash = "#/settings/planning"));
  const part = page.getByRole("region", { name: "Planning" });
  await expect(part.getByLabel("Hours a day")).toHaveCount(0);
  await part.getByRole("switch", { name: "Daily limit" }).click();
  await expect(part.getByLabel("Hours a day")).toHaveValue("8 hr");
  await part.getByLabel("Hours a day").fill("6h");
  await page.keyboard.press("Enter");
  await expect(part.getByLabel("Hours a day")).toHaveValue("6 hr");
  await page.screenshot({ path: "test-results/limit-settings.png" });
  await page.evaluate(() => void (location.hash = "#/day"));
  await expect(load).toHaveText("5 hr of 6 hr planned");
  await expect(load).not.toHaveClass(/over/);
  // Exactly full is fine. A minute more isn't, and it is still added.
  await page.evaluate(() => window.help.seed([], [{ id: "j", title: "Call", date: "2027-01-06", start: 1000, mins: 60 }]));
  await expect(load).toHaveText("6 hr of 6 hr planned");
  await page.getByLabel("Add a task").fill("Tidy today 30 min");
  await page.keyboard.press("Enter");
  await expect(load).toHaveText("6 hr 30 min planned, 30 min over");
  await expect(load).toHaveClass(/over/);
  await page.screenshot({ path: "test-results/limit-day.png" });
  // The filter hides tasks, but the day is as full as before.
  await page.evaluate(() => window.help.setUi({ filter: { goals: ["none"], energy: ["low"], length: [] } }));
  await expect(load).toContainText("6 hr 30 min");
  // It is kept after a restart, and an empty day says nothing.
  await page.evaluate(() => window.help.store.flush());
  const again = await start(context, "#/day");
  await expect(again.locator(".day-list .load")).toContainText("30 min over");
  await again.evaluate(() => void (location.hash = "#/day/2027-01-20"));
  await expect(again.locator(".day-list .load")).toHaveCount(0);
});

test("H2 The phone shows it on Today, and on a day that is too full", async ({ browser }) => {
  const page = await sample(await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 9) Chrome/140.0.0.0 Mobile", timezoneId: "Australia/Sydney", locale: "en-AU" }), "#/today", undefined, [...LIST, { id: "k", title: "Move house", date: "2027-01-07", start: 480, mins: 600 }]);
  const load = page.locator(".phone-head .load");
  await expect(load).toHaveText("5 hr planned");
  await page.evaluate(() => window.help.store.save([{ tbl: "settings", id: "me", set: { limit: 480 } }]));
  await expect(load).toHaveText("5 hr of 8 hr planned");
  await page.evaluate(() => void (location.hash = "#/day/2027-01-06"));
  await expect(load).toHaveCount(0);
  await page.evaluate(() => void (location.hash = "#/day/2027-01-07"));
  await expect(load).toHaveText("2 hr over your limit");
  await page.screenshot({ path: "test-results/limit-phone-day.png" });
  await page.evaluate(() => window.help.store.save([{ tbl: "settings", id: "me", set: { limit: 240 } }]));
  await page.evaluate(() => void (location.hash = "#/today"));
  await expect(load).toHaveText("5 hr planned, 1 hr over");
  await page.screenshot({ path: "test-results/limit-phone.png" });
});

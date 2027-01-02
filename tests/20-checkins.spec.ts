import { AxeBuilder } from "@axe-core/playwright";
import type { Browser, Page } from "@playwright/test";
import { expect, goTo, item, restart, sample, start, test } from "./helpers";

const PHONE = { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 9) Chrome/140.0.0.0 Mobile", timezoneId: "Australia/Sydney", locale: "en-AU" };
const onPhone = async (browser: Browser, hash: string, more = {}) => sample(await browser.newContext({ ...PHONE, ...more }), hash);
const said = (page: Page, id: string) => page.evaluate((id) => { const a = window.help.store.answers.get(id); return a && !a.deleted ? a.text : null; }, id);
const section = (page: Page, name: string | RegExp) => page.getByRole("region", { name });
const clean = async (page: Page) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const r = await new AxeBuilder({ page: page as never }).analyze();
  expect(r.violations.flatMap((v) => v.nodes.map((n) => `${v.id} ${n.target} ${n.any[0]?.message ?? v.help}`))).toEqual([]);
  const wide = await page.evaluate(() => { const m = document.querySelector("main")!, edge = m.getBoundingClientRect().left + m.clientWidth; return m.scrollWidth <= m.clientWidth ? [] : [...m.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().right > edge + 0.5).map((e) => `${e.tagName}.${e.className} ${e.textContent!.slice(0, 30)}`); });
  expect(wide, page.url()).toEqual([]);
};
const EVENING = "2027-01-06T20:30:00+11:00", SUNDAY = "2027-01-10T18:00:00+11:00";

test("E1 A goal has one GPS card with ten steps", async ({ context }) => {
  const page = await sample(context, "#/goal/app");
  const card = section(page, "GPS Goal System");
  await expect(card).toContainText("5 of 10");
  await expect(card.getByRole("link", { name: /Who checks/ })).toContainText("Not yet");
  await page.screenshot({ path: "test-results/gps-card.png" });
  await card.getByRole("link", { name: /Won’t give up/ }).click();
  await page.getByLabel("What won’t you give up for it?").fill("Sunday off");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await page.getByLabel("What’s the smallest version for a bad day?").fill("Fix one line");
  await page.getByLabel("The plan works").selectOption("90");
  await page.getByLabel("I’ll do it").selectOption("60");
  // Under 80% on either one isn't a plan yet.
  await expect(page.getByText("Under 80% that you’ll do it.")).toBeVisible();
  await page.screenshot({ path: "test-results/gps-plan.png", fullPage: true });
  await page.getByLabel("If", { exact: true }).fill("work runs late");
  await page.getByLabel("Then", { exact: true }).fill("I do 10 minutes");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByLabel("Who checks it", { exact: true }).fill("Sam");
  await page.getByLabel("When they check").fill("Fridays");
  await clean(page);
  await page.getByRole("button", { name: "Done" }).click();
  await expect(card).toContainText("9 of 10");
  await expect(card).toContainText("Sam, Fridays");
  expect(await page.evaluate(() => { const { keep, small, works, doIt, checker, checkWhen } = window.help.store.goals.get("app")!; return [keep, small, works, doIt, checker, checkWhen]; })).toEqual(["Sunday off", "Fix one line", 90, 60, "Sam", "Fridays"]);
  await clean(page);
});

test("E2 The Daily Check-In closes today and picks tomorrow's one thing", async ({ context }) => {
  let page = await sample(context, "#/week/2027-01-06");
  const link = (name: string) => page.locator(".sidebar").getByRole("link", { name });
  await expect(link("Check-Ins")).toBeVisible();
  await page.evaluate(() => window.help.store.save([
    { tbl: "goals", id: "app", set: { small: "Fix one typo" } },
    { tbl: "answers", id: "week/2027-01-04/move/readme", set: { kind: "week", date: "2027-01-04", q: "move", key: "readme", goal: "app", text: "picked", deleted: false } },
    { tbl: "answers", id: "week/2027-01-04/move/bug", set: { kind: "week", date: "2027-01-04", q: "move", key: "bug", goal: "app", text: "picked", deleted: false } },
  ]));
  page = await restart(page, "#/week/2027-01-06", EVENING);
  await link("Daily Check-In").click();
  const today = section(page, "Today’s move");
  await expect(today.getByRole("group", { name: "Finish project README" })).toBeVisible();
  await page.screenshot({ path: "test-results/day-pc.png", fullPage: true });
  await clean(page);
  await today.getByRole("button", { name: "I Did That" }).click();
  await expect(today).toContainText("the smallest version");
  expect((await item(page, "readme")).done).toBe(true);
  await today.getByRole("listitem", { name: "Email tutor" }).getByRole("button", { name: "Tomorrow" }).click();
  expect((await item(page, "tutor")).date).toBe("2027-01-07");
  await today.getByRole("listitem", { name: "Buy stamps" }).getByRole("button", { name: "Drop" }).click();
  expect((await item(page, "stamps")).deleted).toBe(true);
  // One line, kept under the goal of today's move unless the person says otherwise.
  await page.getByLabel("What went well today?").fill("The README is finished");
  await page.getByLabel("What went well today?").blur();
  await expect.poll(() => page.evaluate(() => window.help.store.answers.get("day/2027-01-06/win"))).toMatchObject({ text: "The README is finished", goal: "app" });
  await page.getByRole("group", { name: "Save it under" }).getByRole("button", { name: "Climb a V5" }).click();
  await expect.poll(() => page.evaluate(() => window.help.store.answers.get("day/2027-01-06/win"))).toMatchObject({ text: "The README is finished", goal: "climb" });
  // The move booked for tomorrow is offered first.
  const one = section(page, "The one thing");
  await expect(one.getByRole("group", { name: "Offered" })).toContainText("Fix login bug");
  await one.getByRole("button", { name: "Yes" }).click();
  await expect(one.getByRole("group", { name: "Chosen" })).toContainText("Fix login bug");
  expect(await said(page, "day/2027-01-07/one")).toBe("bug");
  // That alone is a full check-in, so it stops asking.
  await expect(link("Check-Ins")).toBeVisible();
  await one.getByRole("button", { name: "Swap" }).click();
  await one.getByLabel("Something else").fill("Write the intro 9am #app");
  await page.keyboard.press("Enter");
  await expect(one.getByRole("group", { name: "Chosen" })).toContainText("Write the intro");
  await expect(one.getByRole("group", { name: "Chosen" })).toContainText("9 am");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await goTo(page, "#/goal/climb");
  await expect(section(page, "Wins")).toContainText("The README is finished");

  // The next evening it asks about exactly that.
  page = await restart(page, "#/check/day", "2027-01-07T21:00:00+11:00");
  await expect(section(page, "Today’s move").getByRole("group", { name: "Write the intro" })).toBeVisible();
  // After midnight it is still the same evening.
  page = await restart(page, "#/check/day", "2027-01-08T01:00:00+11:00");
  await expect(page.getByText("Thursday 7 January")).toBeVisible();
  await expect(page.getByRole("heading", { name: "What’s today’s one thing?" })).toBeVisible();
});

test("E3 The Weekly Reset looks back, fixes one step and books the next moves", async ({ context }) => {
  let page = await sample(context);
  await page.evaluate(() => window.help.store.save([{ tbl: "answers", id: "day/2027-01-06/win", set: { kind: "day", date: "2027-01-06", q: "win", key: null, goal: "app", text: "The README is finished", deleted: false } }]));
  page = await restart(page, "#/week", SUNDAY);
  await page.locator(".sidebar").getByRole("link", { name: "Weekly Reset" }).click();
  const next = () => page.getByRole("button", { name: "Next", exact: true }).click();
  const light = (g: string, l: string) => page.getByRole("group", { name: `How ${g} is going` }).getByRole("button", { name: l }).click();
  await expect(page.getByText("The week of 4 Jan to 10 Jan.")).toBeVisible();
  await expect(section(page, "Launch portfolio app")).toContainText("1 of 3 tasks done");
  await light("Launch portfolio app", "On Track");
  await light("Pass statistics", "Off, With a Plan");
  await light("Climb a V5", "Off, No Plan");
  await page.screenshot({ path: "test-results/week-1.png", fullPage: true });
  await clean(page);
  await next();
  await expect(page.getByText("The README is finished")).toBeVisible();
  await page.getByRole("textbox", { name: "What worked this week?" }).fill("Mornings");
  await next();
  // Only the goals that are off track, each with the first step that is missing.
  await expect(page.locator("section.q")).toHaveCount(2);
  const climb = section(page, "Climb a V5");
  await expect(climb).toContainText("It doesn’t say why you want it.");
  await climb.getByLabel("Change this step").selectOption("who");
  await climb.getByLabel("Who checks it", { exact: true }).fill("Sam");
  await climb.getByLabel("What got in the way of Climb a V5").fill("Too tired");
  await page.screenshot({ path: "test-results/week-3.png", fullPage: true });
  await clean(page);
  await next();
  expect(await page.evaluate(() => window.help.store.goals.get("climb")!.checker)).toBe("Sam");
  const app = section(page, "Launch portfolio app");
  await app.getByRole("button", { name: "Let It Lead" }).click();
  await app.getByLabel("Next move for Launch portfolio app").fill("Put it online");
  await page.keyboard.press("Enter");
  const row = app.getByRole("listitem", { name: "Put it online" });
  await row.getByLabel("Day", { exact: true }).fill("2027-01-13");
  await row.getByLabel("Time", { exact: true }).fill("9am");
  await row.getByLabel("Time", { exact: true }).blur();
  await section(page, "Pass statistics").getByRole("button", { name: "Read chapter 4" }).click();
  await expect.poll(() => page.evaluate(() => [...window.help.store.items.values()].filter((i) => ["Put it online", "Read chapter 4"].includes(i.title)).map((i) => [i.title, i.date, i.start, i.goal]).sort())).toEqual([["Put it online", "2027-01-13", 540, "app"], ["Read chapter 4", "2027-01-11", null, "stats"]]);
  await page.screenshot({ path: "test-results/week-4.png", fullPage: true });
  await clean(page);
  await next();
  const go = section(page, "Tasks that could go");
  await expect(go.getByRole("listitem").first()).toContainText("No goal");
  await expect(go).not.toContainText("Put it online");
  await go.getByRole("listitem", { name: "Phone bill" }).getByRole("button", { name: "Drop" }).click();
  expect((await item(page, "phone")).deleted).toBe(true);
  await page.screenshot({ path: "test-results/week-5.png", fullPage: true });
  await clean(page);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.locator(".sidebar").getByRole("link", { name: "Check-Ins" })).toBeVisible();

  // On its day, the move is the one thing. The leading goal's comes first.
  page = await restart(page, "#/check/day", "2027-01-13T20:30:00+11:00");
  await expect(section(page, "Today’s move").getByRole("group", { name: "Put it online" })).toBeVisible();
  await goTo(page, "#/check");
  await expect(section(page, "Weeks")).toContainText("Pass statistics: off track, with a plan");
  await page.screenshot({ path: "test-results/check-list.png", fullPage: true });
  await clean(page);
});

test("E4 Quarterly Quests and the Life Compass", async ({ context }) => {
  let page = await sample(context, "#/check/life");
  const next = () => page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByLabel("Which direction are you walking in?").fill("I make useful things");
  await clean(page);
  await next();
  await page.getByLabel("Health, score").selectOption("7");
  await page.getByRole("button", { name: "Health" }).click();
  await page.getByLabel("Health: What do you want?").fill("Climb for years");
  await page.screenshot({ path: "test-results/life-2.png", fullPage: true });
  await clean(page);
  await next();
  await page.getByLabel("Visit").fill("Japan\nPeru");
  await next();
  await page.getByLabel("If nothing changes").fill("The same desk");
  await next();
  await page.getByLabel("Where do you live?").fill("Near the sea");
  await clean(page);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await goTo(page, "#/gps/climb");
  await expect(page.getByText("Your North Star: I make useful things")).toBeVisible();

  await goTo(page, "#/check/quarter");
  const reached = (g: string, a: string) => page.getByRole("group", { name: `Did ${g} reach its finish line` }).getByRole("button", { name: a, exact: true }).click();
  await reached("Launch portfolio app", "Yes");
  await page.getByRole("button", { name: "Move It to Done" }).click();
  await reached("Climb a V5", "No");
  await page.getByRole("group", { name: "What held Climb a V5 back" }).getByRole("button", { name: "Stopped Wanting It" }).click();
  await page.getByRole("button", { name: "Move It to Later" }).click();
  await page.screenshot({ path: "test-results/quarter-1.png", fullPage: true });
  await clean(page);
  await next();
  await page.getByRole("textbox", { name: "What is true now that wasn’t 90 days ago?" }).fill("People use it");
  await next();
  await expect(section(page, "Your 3-Year Sketch")).toContainText("Near the sea");
  await page.getByRole("textbox", { name: "What must be true 90 days from now?" }).fill("100 people use it");
  await page.screenshot({ path: "test-results/quarter-3.png", fullPage: true });
  await clean(page);
  expect(await page.evaluate(() => ["app", "climb"].map((g) => window.help.store.goals.get(g)!.status))).toEqual(["done", "later"]);
  await page.getByRole("button", { name: "Add Goal", exact: true }).last().click();
  await expect(page).toHaveURL(/#\/gps\//);
  await page.goBack();
  await page.getByRole("button", { name: "Done", exact: true }).click();

  // It comes back after 90 days, and the compass after a year, with its answers still there.
  page = await restart(page, "#/week", "2027-04-05T12:00:00+10:00");
  const link = (name: string) => page.locator(".sidebar").getByRole("link", { name });
  await expect(link("Weekly Reset")).toBeVisible();
  await page.evaluate(() => window.help.store.save([{ tbl: "settings", id: "me", set: { weekly: false, daily: false } }]));
  await expect(link("Check-Ins")).toBeVisible();
  page = await restart(page, "#/week", "2027-04-06T12:00:00+10:00");
  await expect(link("Quarterly Quests")).toBeVisible();
  page = await restart(page, "#/check/life", "2028-01-06T12:00:00+11:00");
  await expect(page.getByText("You last went through this on Wed 6 Jan 2027. Still true?")).toBeVisible();
  await expect(page.getByLabel("Which direction are you walking in?")).toHaveValue("I make useful things");
  await page.getByRole("button", { name: "5. 3-Year Sketch" }).click();
  await page.getByRole("button", { name: "Still True" }).click();
  expect(await said(page, "life//done")).toBe("2028-01-06");
});

test("E5 Check-ins are announced at their times, until they are done", async ({ context }) => {
  const page = await sample(context);
  const plan = (id: string) => page.evaluate((id) => window.help.plan().filter((r) => r.id.startsWith(id)).map((r) => [r.at, r.title, r.body, r.go]), id);
  await page.evaluate(() => window.help.store.save([{ tbl: "answers", id: "day/2027-01-07/one", set: { kind: "day", date: "2027-01-07", q: "one", key: null, goal: "app", text: "bug", deleted: false } }]));
  const days = await plan("check-day");
  expect(days[0]).toEqual(["2027-01-06T20:00", "Daily Check-In", "2 minutes: what went well, and tomorrow’s one thing.", "#/check/day"]);
  expect(days[1]).toEqual(["2027-01-07T20:00", "Daily Check-In", "Did it happen? Fix login bug", "#/check/day"]);
  expect((await plan("check-week")).map((r) => r[0])).toEqual(["2027-01-10T17:00", "2027-01-17T17:00", "2027-01-24T17:00", "2027-01-31T17:00"]);
  await page.evaluate(() => window.help.store.save([{ tbl: "answers", id: "day/2027-01-06/done", set: { kind: "day", date: "2027-01-06", q: "done", key: null, goal: null, text: "2027-01-06", deleted: false } }]));
  expect((await plan("check-day"))[0][0]).toBe("2027-01-07T20:00");
  await goTo(page, "#/settings");
  const box = section(page, "Check-ins");
  await box.getByLabel("Weekly Reset day").selectOption("0");
  expect((await plan("check-week"))[0][0]).toBe("2027-01-11T17:00");
  await box.getByLabel("Daily Check-In time").fill("12:30 am");
  await box.getByLabel("Daily Check-In time").blur();
  await expect.poll(async () => (await plan("check-day"))[0][0]).toBe("2027-01-08T00:30");
  await box.getByRole("group", { name: "Daily Check-In" }).getByRole("button", { name: "Off" }).click();
  await box.getByRole("group", { name: "Weekly Reset" }).getByRole("button", { name: "Off" }).click();
  expect(await plan("check-")).toEqual([]);
  // With no goals there is nothing to check.
  const fresh = await start(await context.browser()!.newContext({ timezoneId: "Australia/Sydney", locale: "en-AU" }), "", EVENING);
  expect(await fresh.evaluate(() => window.help.plan().filter((r) => r.id.startsWith("check-")))).toEqual([]);
  await expect(fresh.locator(".sidebar").getByRole("link", { name: "Check-Ins" })).toBeVisible();
});

test("E6 Answers are backed up, restored and exported", async ({ context }) => {
  const page = await sample(context, "#/check/life");
  await page.getByLabel("Which direction are you walking in?").fill("I make useful things");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect.poll(() => said(page, "life//north")).toBe("I make useful things");
  const r = await page.evaluate(async () => {
    const { store, backupText, readBackup, restore, asMarkdown, startBackups } = window.help;
    startBackups({ save: async () => ({ also: true }), list: async () => [], read: async () => "", forget: async () => {}, folder: async () => null, file: async () => true });
    store.save([{ tbl: "goals", id: "app", set: { keep: "Sunday off", works: 90, doIt: 80 } }]);
    const text = backupText(), md = asMarkdown();
    store.save([{ tbl: "answers", id: "life//north", set: { text: "Something else" } }, { tbl: "answers", id: "life//sketch-work", set: { kind: "life", date: "", q: "sketch-work", key: null, goal: null, text: "New", deleted: false } }]);
    await restore(readBackup(text));
    const after = [store.answers.get("life//north")!.text, store.answers.get("life//sketch-work")!.deleted];
    // A backup from before check-ins existed still opens.
    const old = JSON.parse(text);
    delete old.answers;
    return { md, after, old: readBackup(JSON.stringify(old)).answers };
  });
  expect(r.after).toEqual(["I make useful things", true]);
  expect(r.old).toEqual([]);
  for (const line of ["## Life Compass", "- North Star: I make useful things", "Won’t give up: Sunday off", "How sure: 90% it works, 80% it gets done"]) expect(r.md).toContain(line);
});

test("E8 Two devices that answer the same question end up with one answer", async ({ browser }) => {
  const a = await sample(await browser.newContext({ timezoneId: "Australia/Sydney" }), "#/check/day"), b = await sample(await browser.newContext({ timezoneId: "Australia/Sydney" }), "#/check/day");
  const write = async (page: Page, text: string) => {
    await page.getByLabel("What went well today?").fill(text);
    await expect.poll(() => said(page, "day/2027-01-06/win")).toBe(text);
  };
  const send = async (from: Page, to: Page) => {
    const m = await from.evaluate(() => window.help.store.changesFor("other", 0));
    await to.evaluate((m) => window.help.store.receive(m.changes, { key: "seen:x", value: String(m.upTo) }), m);
  };
  await write(a, "From the PC");
  await send(a, b);
  await expect(b.getByLabel("What went well today?")).toHaveValue("From the PC");
  await write(b, "From the phone");
  await send(b, a);
  await expect(a.getByLabel("What went well today?")).toHaveValue("From the phone");
  for (const page of [a, b]) expect(await page.evaluate(() => window.help.store.answers.size)).toBe(1);
});

test("E7 Check-ins fit the phone", async ({ browser }) => {
  for (const colorScheme of ["light", "dark"] as const) {
    let page = await onPhone(browser, "#/today", { colorScheme, viewport: { width: 360, height: 800 } });
    await page.evaluate((larger) => window.help.store.save([{ tbl: "goals", id: "app", set: { small: "Fix one typo in the README" } }, { tbl: "settings", id: "me", set: { textSize: larger } }]), colorScheme === "dark" ? ("larger" as const) : ("default" as const));
    page = await restart(page, "#/today", EVENING);
    await page.screenshot({ path: `test-results/today-phone-${colorScheme}.png` });
    await expect(page.getByRole("button", { name: "Add", exact: true })).toBeInViewport({ ratio: 1 });
    await clean(page);
    await page.getByRole("link", { name: /Daily Check-In/ }).click();
    await clean(page);
    await page.screenshot({ path: `test-results/day-phone-${colorScheme}.png` });
    await page.evaluate(() => document.querySelector("main")!.scrollTo(0, 1e5));
    await page.screenshot({ path: `test-results/day-phone-end-${colorScheme}.png` });
    for (const hash of ["#/check", "#/check/week", "#/check/week/4", "#/check/week/5", "#/check/quarter/3", "#/check/life/2", "#/gps/app/2", "#/gps/app/3", "#/goal/app", "#/goals"]) {
      await goTo(page, hash);
      await clean(page);
      await page.screenshot({ path: `test-results/phone-${colorScheme}${hash.slice(1).replaceAll("/", "-")}.png` });
    }
    await page.context().close();
  }
});

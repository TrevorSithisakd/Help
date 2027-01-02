import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { block, dragTo, expect, goTo, GOALS, items, middle, restart, sample, spot, test } from "./helpers";

// Things the owner asked for after the 46 checks were locked. Numbered A1, A2 and so on.
test("A1 Click the calendar to add a task", async ({ context }) => {
  const page = await sample(context, "#/week/2027-01-06");
  const n = (await items(page)).length;
  const name = page.getByRole("textbox", { name: "Task name" });
  const click = async (day: string, mins: number) => {
    const p = await spot(page, day, mins);
    await page.mouse.click(p.x, p.y);
  };
  const last = async () => (await items(page)).at(-1);
  await click("2027-01-08", 1100);
  await expect(name).toBeFocused();
  await page.screenshot({ path: "test-results/click-week.png" });
  await page.keyboard.type("Stretch 45 min #climb");
  await page.keyboard.press("Enter");
  await expect(name).toHaveCount(0);
  expect(await last()).toMatchObject({ kind: "task", title: "Stretch", date: "2027-01-08", start: 1080, mins: 45, goal: "climb" });
  // A typed time moves it within the clicked day, and a typed day counts from today.
  await click("2027-01-09", 1100);
  await page.keyboard.type("Read 8pm");
  await page.keyboard.press("Enter");
  expect(await last()).toMatchObject({ title: "Read", date: "2027-01-09", start: 1200 });
  await click("2027-01-10", 700);
  await page.keyboard.type("Call tomorrow");
  await page.keyboard.press("Enter");
  expect(await last()).toMatchObject({ title: "Call", date: "2027-01-07", start: 690 });
  expect(await items(page)).toHaveLength(n + 3);
  // Escape and no name leave nothing. Clicking away keeps a typed name and doesn't open another field.
  await click("2027-01-09", 500);
  await page.keyboard.type("Nope");
  await page.keyboard.press("Escape");
  await click("2027-01-09", 500);
  await click("2027-01-08", 700);
  await expect(name).toHaveCount(0);
  expect(await items(page)).toHaveLength(n + 3);
  await click("2027-01-09", 500);
  await page.keyboard.type("Kept");
  await click("2027-01-08", 700);
  await expect(name).toHaveCount(0);
  expect(await items(page)).toHaveLength(n + 4);
  expect(await last()).toMatchObject({ title: "Kept", start: 480 });
  // Closing a menu by clicking the calendar only closes the menu, and clicking a card still opens it.
  await page.getByRole("button", { name: "Filter" }).click();
  await click("2027-01-05", 700);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(name).toHaveCount(0);
  await block(page, "work").click({ position: { x: 20, y: 10 } });
  await expect(page).toHaveURL(/item\/work/);
  // The all-day row, the day view and the month view.
  await goTo(page, "#/week/2027-01-06");
  await page.locator('[data-allday="2027-01-07"]').click();
  await page.keyboard.type("All day one");
  await page.keyboard.press("Enter");
  expect(await last()).toMatchObject({ title: "All day one", date: "2027-01-07", start: null });
  await goTo(page, "#/day/2027-01-06");
  await click("2027-01-06", 1260);
  await page.keyboard.type("Pack bag");
  await page.keyboard.press("Enter");
  expect(await last()).toMatchObject({ title: "Pack bag", date: "2027-01-06", start: 1260 });
  await goTo(page, "#/month/2027-01-06");
  await page.locator('[data-day="2027-01-21"]').click({ position: { x: 60, y: 80 } });
  await expect(name).toBeFocused();
  await page.screenshot({ path: "test-results/click-month.png" });
  await page.keyboard.type("Month task");
  await page.keyboard.press("Enter");
  expect(await last()).toMatchObject({ title: "Month task", date: "2027-01-21", start: null });
  await expect(page.locator('[data-day="2027-01-21"]')).toContainText("Month task");
  expect(await items(page)).toHaveLength(n + 7);
});

/** Whether an hour line can be seen in a day's column: its pixels differ from the ones just above it. */
async function lineShows(page: Page, day: string, hour: number) {
  const p = await spot(page, day, hour * 60);
  const shot = (await page.screenshot({ clip: { x: Math.round(p.x), y: Math.round(p.y) - 6, width: 4, height: 12 } })).toString("base64");
  return page.evaluate(async (src) => {
    const img = new Image();
    img.src = `data:image/png;base64,${src}`;
    await img.decode();
    const c = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height }).getContext("2d")!;
    c.drawImage(img, 0, 0);
    const d = c.getImageData(1, 0, 1, img.height).data;
    return new Set(Array.from({ length: img.height }, (_, y) => `${d[y * 4]},${d[y * 4 + 1]},${d[y * 4 + 2]}`)).size > 1;
  }, shot);
}
test("A2 Hour lines cross today's column", async ({ context }) => {
  const page = await sample(context, "#/week/2027-01-06", [], []);
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await goTo(page, "#/week/2027-01-06");
    expect(await lineShows(page, "2027-01-06", 18), `week, ${scheme}`).toBe(true);
    expect(await lineShows(page, "2027-01-08", 18), `another day, ${scheme}`).toBe(true);
    await page.screenshot({ path: `test-results/lines-${scheme}.png` });
    await goTo(page, "#/day/2027-01-06");
    expect(await lineShows(page, "2027-01-06", 18), `day, ${scheme}`).toBe(true);
  }
});

// Downloading and installing are tested on Windows by tests/update-on-windows.ps1.
test("A3 A waiting update is offered, never forced", async ({ context }) => {
  const page = await sample(context, "#/week/2027-01-06");
  const update = page.getByRole("button", { name: "Update", exact: true });
  await expect(update).toHaveCount(0);
  await page.evaluate(() => window.help.setUi({ update: { version: "9.9.9", swaps: false, notes: ["Colour your goals.", "Repeat every other day: pick it in the Repeat list, or type it."] } }));
  // It is red, and its label can be read, in light and dark.
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(update).toHaveCSS("background-color", "rgb(196, 40, 31)");
    expect((await new AxeBuilder({ page: page as never }).include(".btn.update").withRules("color-contrast").analyze()).violations).toEqual([]);
    await page.screenshot({ path: `test-results/update-${colorScheme}.png`, clip: { x: 640, y: 0, width: 640, height: 120 } });
  }
  await update.click();
  await expect(page.getByRole("dialog")).toContainText("Update to version 9.9.9");
  await expect(page.getByRole("list", { name: "What’s new" }).getByRole("listitem")).toHaveText(["Colour your goals.", "Repeat every other day: pick it in the Repeat list, or type it."]);
  await expect(page.getByRole("dialog").getByRole("button")).toHaveText(["Update and Restart", "Cancel"]);
  await page.screenshot({ path: "test-results/update.png" });
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(update).toBeVisible();
  await goTo(page, "#/item/work");
  await expect(update).toBeVisible();
});

test("A4 Drag goals between states, with three active at most", async ({ context }) => {
  let page = await sample(context, "#/goals", [...GOALS, { id: "cello", name: "Learn the cello", colour: "teal", status: "later" }, { id: "run", name: "Run 10 km", colour: "orange", status: "later" }]);
  const list = async () => Object.fromEntries(await Promise.all(["active", "later", "done"].map(async (s) => [s, await page.locator(`[data-goals="${s}"] [data-goal]`).evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.goal))])));
  const goal = (id: string) => page.locator(`[data-goal="${id}"]`);
  const drag = async (id: string, to: import("@playwright/test").Locator, below = false) => {
    const b = await middle(to);
    await dragTo(page, await middle(goal(id)), { x: b.x, y: below ? b.top + b.h - 3 : b.top + 3 });
  };
  const start = { active: ["app", "stats", "climb"], later: ["cello", "run"], done: [] };
  expect(await list()).toEqual(start);
  // A fourth active goal is refused and says why.
  await drag("cello", goal("stats"));
  expect(await list()).toEqual(start);
  await expect(page.getByRole("region", { name: "Message" })).toContainText("You already have 3 active goals");
  // An empty state takes a goal, which makes room for another. Letting go never opens the goal.
  await drag("climb", page.locator('[data-goals="done"] li'));
  expect(await list()).toEqual({ active: ["app", "stats"], later: ["cello", "run"], done: ["climb"] });
  await drag("run", goal("stats"));
  expect(await list()).toEqual({ active: ["app", "run", "stats"], later: ["cello"], done: ["climb"] });
  await expect(page).toHaveURL(/#\/goals$/);
  await expect(page.locator(".sidebar .goal-link strong")).toHaveText(["Launch portfolio app", "Run 10 km", "Pass statistics"]);
  // The order can change within a state, even a full one.
  await drag("app", goal("stats"), true);
  expect((await list()).active).toEqual(["run", "stats", "app"]);
  // Escape and letting go outside leave it where it was, and Undo puts it back.
  const from = await middle(goal("cello"));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y + 60, { steps: 5 });
  await page.screenshot({ path: "test-results/goal-drag.png" });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect((await list()).later).toEqual(["cello"]);
  await drag("run", goal("cello"));
  expect(await list()).toEqual({ active: ["stats", "app"], later: ["run", "cello"], done: ["climb"] });
  await page.keyboard.press("Control+z");
  expect((await list()).active).toEqual(["run", "stats", "app"]);
  // The keyboard does the same, and it all survives a restart.
  await goal("app").getByRole("link").focus();
  await page.keyboard.press("Alt+ArrowDown");
  expect(await list()).toEqual({ active: ["run", "stats"], later: ["app", "cello"], done: ["climb"] });
  await expect(goal("app").getByRole("link")).toBeFocused();
  page = await restart(page, "#/goals");
  expect(await list()).toEqual({ active: ["run", "stats"], later: ["app", "cello"], done: ["climb"] });
  await goal("run").getByRole("link").click();
  await expect(page).toHaveURL(/goal\/run/);
});

test("A5 Add sits with the unscheduled tasks", async ({ context }) => {
  const page = await sample(context, "#/week/2027-01-06");
  const add = page.getByRole("button", { name: "Add", exact: true });
  await expect(add).toHaveCount(1);
  await expect(page.getByRole("region", { name: "Unscheduled" }).getByRole("button", { name: "Add", exact: true })).toBeVisible();
  await page.screenshot({ path: "test-results/add-closed.png" });
  await add.click();
  await page.keyboard.type("Buy a new rope #climb");
  await page.screenshot({ path: "test-results/add-open.png" });
  await page.keyboard.press("Enter");
  await expect(page.locator('[data-list="unscheduled"]')).toContainText("Buy a new rope");
  // With the sidebar hidden, a stand-in in the toolbar and the N key both open the same box.
  for (const open of [() => add.click(), () => page.keyboard.press("n")]) {
    await page.getByRole("button", { name: "Hide Sidebar" }).click();
    await expect(add).toHaveCount(1);
    await open();
    await expect(page.locator(".sidebar").getByRole("textbox", { name: "Add a task" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
});

test("A6 Settings for the person and the look", async ({ context }) => {
  let page = await sample(context, "#/week/2027-01-06");
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const LIGHT = "rgb(255, 255, 255)", DARK = "rgb(28, 28, 30)";
  const theme = (name: string) => page.getByRole("radio", { name }).check({ force: true });
  await page.emulateMedia({ colorScheme: "light" });
  await page.locator(".sidebar").getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  // Follows Windows until told otherwise, then holds to the choice whatever Windows does.
  expect(await bg()).toBe(LIGHT);
  await page.emulateMedia({ colorScheme: "dark" });
  expect(await bg()).toBe(DARK);
  await theme("Light");
  expect(await bg()).toBe(LIGHT);
  expect((await new AxeBuilder({ page: page as never }).analyze()).violations).toEqual([]);
  await page.emulateMedia({ colorScheme: "light" });
  await theme("Dark");
  expect(await bg()).toBe(DARK);
  await page.getByRole("textbox", { name: "Name" }).fill("Sam Lee");
  await page.keyboard.press("Tab");
  expect((await new AxeBuilder({ page: page as never }).analyze()).violations).toEqual([]);
  await page.screenshot({ path: "test-results/settings-dark.png" });
  const size = () => page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize));
  const was = await size();
  await page.getByRole("button", { name: "Large", exact: true }).click();
  expect(await size()).toBeCloseTo(was * 1.125, 1);
  await page.screenshot({ path: "test-results/settings-large.png" });
  // Ctrl+Z is for the planner, not for settings.
  await page.locator("h1").click();
  await page.keyboard.press("Control+z");
  expect(await bg()).toBe(DARK);
  // All of it survives a restart and is in the change log.
  page = await restart(page, "#/week/2027-01-06");
  await page.emulateMedia({ colorScheme: "light" });
  expect(await bg()).toBe(DARK);
  expect(await size()).toBeCloseTo(was * 1.125, 1);
  await expect(page.locator(".side-foot")).toContainText("Sam Lee");
  expect(await page.evaluate(async () => JSON.stringify((await window.help.replayed()).settings) === JSON.stringify((await window.help.dump()).settings))).toBe(true);
  await page.keyboard.press("Control+,");
  await expect(page).toHaveURL(/#\/settings$/);
  await theme("Match Windows");
  await page.getByRole("button", { name: "Default" }).click();
  expect(await bg()).toBe(LIGHT);
  await page.screenshot({ path: "test-results/settings-light.png" });
});

test("A7 Profile picture", async ({ context }) => {
  let page = await sample(context, "#/settings/general");
  const shown = page.locator("main .avatar img");
  const choose = page.getByLabel("Profile picture file");
  await expect(page.locator("main b", { hasText: "Picture" })).toBeVisible();
  // A wide picture: red on both sides and green in the middle.
  const png = Buffer.from(await page.evaluate(() => {
    const c = Object.assign(document.createElement("canvas"), { width: 900, height: 300 });
    const pen = c.getContext("2d")!;
    for (const [colour, x] of [["#f00", 0], ["#0f0", 300], ["#f00", 600]] as const) (pen.fillStyle = colour, pen.fillRect(x, 0, 300, 300));
    return c.toDataURL("image/png").split(",")[1];
  }), "base64");
  const picker = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose Picture" }).click();
  await (await picker).setFiles({ name: "me.png", mimeType: "image/png", buffer: png });
  await expect(shown).toBeVisible();
  await expect(page.locator(".side-foot img")).toBeVisible();
  // It is kept as a small square cut from the middle.
  const look = () => shown.evaluate((e) => {
    const img = e as HTMLImageElement, c = Object.assign(document.createElement("canvas"), { width: img.naturalWidth, height: img.naturalHeight }), pen = c.getContext("2d")!;
    pen.drawImage(img, 0, 0);
    return { w: img.naturalWidth, h: img.naturalHeight, green: [10, 128, 246].every((x) => { const [r, g] = pen.getImageData(x, 128, 1, 1).data; return g > 200 && r < 60; }), size: img.src.length };
  });
  expect(await look()).toMatchObject({ w: 256, h: 256, green: true });
  expect((await look()).size).toBeLessThan(100_000);
  await page.getByRole("textbox", { name: "Name" }).fill("Sam Lee");
  await page.keyboard.press("Tab");
  expect((await new AxeBuilder({ page: page as never }).analyze()).violations).toEqual([]);
  // A file that isn't a picture changes nothing and says so.
  await choose.setInputFiles({ name: "notes.png", mimeType: "image/png", buffer: Buffer.from("not a picture") });
  await expect(page.getByRole("region", { name: "Message" })).toContainText("couldn’t be opened as a picture");
  expect(await look()).toMatchObject({ green: true });
  page = await restart(page, "#/settings/general");
  await expect(page.locator("main .avatar img")).toBeVisible();
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.locator(".avatar img")).toHaveCount(0);
  await expect(page.locator("main .avatar")).toHaveText("S");
  // A planner saved before pictures existed opens, keeps its settings and can take one.
  await page.evaluate(async () => {
    await window.help.store.flush();
    await (window.help.store as unknown as { driver: { batch(s: unknown[]): Promise<void> } }).driver.batch([{ sql: "ALTER TABLE settings DROP COLUMN photo", args: [] }]);
  });
  page = await restart(page, "#/settings/general");
  await expect(page.locator(".side-foot")).toContainText("Sam Lee");
  await page.getByLabel("Profile picture file").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: png });
  await expect(page.locator("main .avatar img")).toBeVisible();
});

test("A8 Date, time and choice menus match the app", async ({ context }) => {
  const page = await sample(context, "#/item/tutor");
  const get = async () => (await items(page)).find((i) => i.id === "tutor")!;
  const pop = page.getByRole("dialog");
  // Date: a click opens the app's own calendar, and a day or a shortcut sets it.
  await page.getByLabel("Date", { exact: true }).click();
  await expect(pop.getByRole("button", { name: "Wednesday 6 January" })).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: "test-results/pick-date.png" });
  await pop.getByRole("button", { name: "Next month" }).click();
  await pop.getByRole("button", { name: "Friday 12 February" }).click();
  await expect(pop).toHaveCount(0);
  expect((await get()).date).toBe("2027-02-12");
  await page.getByRole("button", { name: "Open Calendar" }).click();
  await pop.getByRole("button", { name: "Tomorrow" }).click();
  expect((await get()).date).toBe("2027-01-07");
  // The keyboard works the whole way, and Escape changes nothing.
  await page.getByLabel("Date", { exact: true }).focus();
  await page.keyboard.press("Alt+ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await expect(pop.getByRole("button", { name: "Friday 15 January" })).toBeFocused();
  await page.keyboard.press("Enter");
  expect((await get()).date).toBe("2027-01-15");
  await page.keyboard.press("Alt+ArrowDown");
  await page.keyboard.press("Escape");
  await expect(pop).toHaveCount(0);
  // Time: opens at the time that is set.
  await page.getByLabel("Time", { exact: true }).click();
  await expect(pop.getByRole("button", { name: "4 pm", exact: true })).toBeInViewport();
  await page.screenshot({ path: "test-results/pick-time.png" });
  await pop.getByRole("button", { name: "5:30 pm" }).click();
  expect((await get()).start).toBe(1050);
  // Typing still works.
  await page.getByLabel("Time", { exact: true }).fill("09:10");
  await page.keyboard.press("Enter");
  expect((await get()).start).toBe(550);
  // Length has a list too.
  await page.getByLabel("Length", { exact: true }).click();
  await pop.getByRole("button", { name: "45 min", exact: true }).click();
  expect((await get()).mins).toBe(45);
  // Repeat and energy: the lists are the app's, not the system's.
  for (const [name, choice, field, want] of [["Energy", "High", "energy", "high"]] as const) {
    const box = page.getByLabel(name, { exact: true });
    expect(await box.evaluate((e) => getComputedStyle(e).appearance)).toBe("base-select");
    await box.click();
    await page.waitForTimeout(100);
    await page.screenshot({ path: `test-results/pick-${field}.png` });
    await box.getByRole("option", { name: choice, exact: true }).click();
    expect((await get())[field]).toBe(want);
  }
  // Nothing fails the accessibility rules with a pop-up open, in light or dark.
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    for (const name of ["Open Calendar", "Open Times", "Open Lengths", "Open End Times"]) {
      await page.getByRole("button", { name }).click();
      await page.waitForTimeout(250); // until it has faded in
      expect((await new AxeBuilder({ page: page as never }).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0].html}`)).toEqual([]);
      await page.screenshot({ path: `test-results/${name.replace(" ", "-")}-${colorScheme}.png` });
      await page.keyboard.press("Escape");
    }
  }
  // An event can't end before it starts.
  await goTo(page, "#/item/due");
  await page.getByRole("button", { name: "Open Calendar" }).last().click();
  await expect(pop.getByRole("button", { name: "Thursday 7 January" })).toBeDisabled();
});

test("A9 A new version is noticed while the app is open", async ({ context }) => {
  const page = await sample(context, "#/week/2027-01-06");
  await page.clock.install({ time: new Date("2027-01-06T12:40:00+11:00") });
  await page.evaluate(() => {
    Object.assign(window, { looks: 0, found: null });
    window.help.watchForUpdates(async () => ((window as never as { looks: number }).looks++, (window as never as { found: Awaited<ReturnType<NonNullable<Parameters<typeof window.help.watchForUpdates>[0]>>> }).found));
  });
  const looks = () => page.evaluate(() => (window as never as { looks: number }).looks);
  const update = page.getByRole("button", { name: "Update", exact: true });
  expect(await looks()).toBe(1);
  // Coming straight back doesn't look again, but coming back after a while does.
  await page.evaluate(() => void dispatchEvent(new Event("focus")));
  expect(await looks()).toBe(1);
  await page.clock.runFor(3 * 60_000);
  await page.evaluate(() => void dispatchEvent(new Event("focus")));
  expect(await looks()).toBe(2);
  await expect(update).toHaveCount(0);
  // Left open, it notices within 15 minutes.
  await page.evaluate(() => Object.assign(window, { found: { version: "9.9.9", notes: [], swaps: true } }));
  await page.clock.runFor(15 * 60_000);
  await expect(update).toBeVisible();
});

test("A10 Times and lengths are typed freely, and the end follows the length", async ({ context }) => {
  const page = await sample(context, "#/item/tutor"); // 4 pm for half an hour
  const read = await page.evaluate(() => {
    const { typedTime: t, typedLength: l } = window.help;
    return {
      times: ["2:30pm", "2.30 p.m.", "14:30", "1430", "230p", "2:30", "9", "9 am", "09:10", "12", "12am", "noon", "0:15", "25", "9:75", "13pm", "soon", ""].map((s) => t(s)),
      after: ([["11", 600], ["1", 600], ["11:30", 600], ["9:30", 600], ["10", 600], ["3:15", 840], ["1", 1380], ["9am", 600]] as [string, number][]).map(([s, a]) => t(s, a)),
      lengths: ["50", "1h 20", "1 hr 20 min", "1.5 hours", "1.5", "1:20", "2", "90m", "3 min", "1 hour and 5 minutes", "24h", "0", "25h", "2000", "ages", "-5"].map((s) => l(s)),
    };
  });
  expect(read.times).toEqual([870, 870, 870, 870, 870, 870, 540, 540, 550, 720, 0, 720, 15, null, null, null, null, null]);
  expect(read.after).toEqual([660, 780, 690, 1290, 1320, 915, 60, 540]);
  expect(read.lengths).toEqual([50, 80, 80, 90, 90, 80, 120, 90, 3, 65, 1440, null, null, null, null, null]);

  const get = async (id = "tutor") => { const i = (await items(page)).find((i) => i.id === id)!; return [i.date, i.start, i.mins]; };
  const field = (name: string) => page.getByLabel(name, { exact: true });
  const type = async (name: string, text: string) => { await field(name).click(); await page.keyboard.type(text); await page.keyboard.press("Enter"); };
  const day = (await get())[0] as string;
  await expect(field("End time")).toHaveValue("4:30 pm");
  // The length moves the end, and the end sets the length. Typing replaces what is there.
  await type("Length", "1h 20");
  expect(await get()).toEqual([day, 960, 80]);
  await expect(field("Length")).toHaveValue("1 hr 20 min");
  await expect(field("End time")).toHaveValue("5:20 pm");
  await type("End time", "6:05");
  expect(await get()).toEqual([day, 960, 125]);
  // Moving the start keeps the length.
  await type("Time", "9:15am");
  expect(await get()).toEqual([day, 555, 125]);
  await expect(field("End time")).toHaveValue("11:20 am");
  // Leaving the field saves it too.
  await field("Length").click();
  await page.keyboard.type("50");
  await page.keyboard.press("Tab");
  expect(await get()).toEqual([day, 555, 50]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The end's list shows how long each choice would make it.
  await field("End time").click();
  await page.waitForTimeout(250);
  await page.screenshot({ path: "test-results/end-times.png" });
  await page.getByRole("dialog").getByRole("button", { name: "10:45 am 1 hr 30 min" }).click();
  expect(await get()).toEqual([day, 555, 90]);
  // Past midnight, it says so.
  await type("Time", "11pm");
  await expect(field("End time")).toHaveValue("12:30 am (next day)");
  // Something unreadable changes nothing and says what would work. Escape puts the old value back.
  await type("Time", "soonish");
  await expect(page.getByRole("alert")).toHaveText("Try 2:30 pm or 14:30.");
  await page.screenshot({ path: "test-results/typed-bad.png" });
  expect((await new AxeBuilder({ page: page as never }).analyze()).violations.map((v) => v.id)).toEqual([]);
  expect(await get()).toEqual([day, 1380, 90]);
  await page.keyboard.press("Escape");
  await expect(field("Time")).toHaveValue("11 pm");
  await expect(page.getByRole("alert")).toHaveCount(0);
  // One undo takes back one change.
  await field("Time").blur();
  await page.keyboard.press("Control+z");
  expect(await get()).toEqual([day, 555, 90]);

  // A task with no time yet: an end alone works out the start.
  await page.evaluate(() => window.help.seed([], [{ id: "loose", title: "Loose", mins: 45 }]));
  await goTo(page, "#/item/loose");
  await type("End time", "5pm");
  expect(await get("loose")).toEqual(["2027-01-06", 975, 45]);
  await expect(field("Time")).toHaveValue("4:15 pm");
});

test("A11 The Goals heading opens all goals", async ({ context }) => {
  const page = await sample(context, "#/week/2027-01-06");
  const heading = page.getByRole("heading", { name: "Goals", exact: true }).getByRole("link");
  await heading.click();
  await expect(page.getByRole("heading", { name: "All Goals" })).toBeVisible();
  await expect(heading).toHaveAttribute("aria-current", "page");
  await page.screenshot({ path: "test-results/goals-heading.png" });
});

test("A12 Settings says which version this is", async ({ context }) => {
  const page = await sample(context, "#/settings/general");
  const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
  await expect(page.locator("main")).toContainText(`${version} for Windows`);
});

test("A13 Tasks and events share a soft shape: a circle marks a task, a bar marks an event", async ({ context }) => {
  const page = await sample(context, "#/week/2027-01-06");
  const look = (id: string) => block(page, id).evaluate((e) => ({ bar: getComputedStyle(e, "::before").content !== "none", circle: !!e.querySelector(".check"), outline: getComputedStyle(e).boxShadow.includes("inset"), fill: getComputedStyle(e).backgroundColor }));
  const task = await look("tutor"), event = await look("lec2");
  expect(task).toEqual({ bar: false, circle: true, outline: false, fill: event.fill });
  expect(event).toMatchObject({ bar: true, circle: false, outline: false });
  await expect(page.getByText("All day", { exact: true })).toBeVisible();
});

test("A14 A click or a drag on the calendar can add a task or an event, and nothing by accident", async ({ context }) => {
  const page = await sample(context, "#/week/2027-01-06");
  const n = (await items(page)).length;
  const last = async () => (await items(page)).at(-1);
  const click = async (day: string, mins: number) => {
    const p = await spot(page, day, mins);
    await page.mouse.click(p.x, p.y);
    return p;
  };
  const task = page.getByRole("textbox", { name: "Task name" }), event = page.getByRole("textbox", { name: "Event name" });
  // A click starts as a task, and can be switched to an event. What is typed stays.
  await click("2027-01-08", 1100);
  await page.keyboard.type("Dinner");
  await expect(page.locator(".new-task")).toContainText("6 to 6:30 pm");
  await page.getByRole("button", { name: "Event", exact: true }).click();
  await expect(event).toBeFocused();
  await expect(event).toHaveValue("Dinner");
  await page.screenshot({ path: "test-results/kind-week.png" });
  expect((await new AxeBuilder({ page: page as never }).include(".new-task").analyze()).violations).toEqual([]);
  await page.keyboard.press("Enter");
  expect(await last()).toMatchObject({ kind: "event", title: "Dinner", date: "2027-01-08", start: 1080, mins: 60 });
  // A drag starts as an event, and can be switched to a task of the same length. The keyboard can switch it too.
  const from = await spot(page, "2027-01-09", 600);
  await dragTo(page, from, { x: from.x, y: from.y + 66 });
  await expect(event).toBeFocused();
  await page.keyboard.type("Essay");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(task).toBeFocused();
  await page.keyboard.press("Enter");
  expect(await last()).toMatchObject({ kind: "task", title: "Essay", date: "2027-01-09", start: 600, mins: 90 });
  // A hand that slips a few pixels still clicks.
  const p = await spot(page, "2027-01-10", 607);
  await dragTo(page, p, { x: p.x + 2, y: p.y + 6 });
  await expect(task).toBeFocused();
  // Backspace and Delete drop an empty one, and only edit one with a name.
  await page.keyboard.type("ab");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await expect(task).toBeVisible();
  await page.keyboard.press("Backspace");
  await expect(task).toHaveCount(0);
  await click("2027-01-10", 700);
  await page.keyboard.press("Delete");
  await expect(task).toHaveCount(0);
  // A drawn one left without a name leaves nothing either.
  await dragTo(page, p, { x: p.x, y: p.y + 60 });
  await click("2027-01-08", 700);
  await expect(page.locator(".new-task")).toHaveCount(0);
  expect(await items(page)).toHaveLength(n + 2);
  // The all-day row and the month have the same choice.
  await page.locator('[data-allday="2027-01-07"]').click();
  await page.getByRole("button", { name: "Event", exact: true }).click();
  await page.keyboard.type("Holiday");
  await page.screenshot({ path: "test-results/kind-allday.png" });
  await page.keyboard.press("Enter");
  expect(await last()).toMatchObject({ kind: "event", title: "Holiday", date: "2027-01-07", start: null });
  await goTo(page, "#/month/2027-01-06");
  await page.locator('[data-day="2027-01-24"]').click({ position: { x: 60, y: 80 } });
  await page.getByRole("button", { name: "Event", exact: true }).click();
  await page.keyboard.type("Party");
  await page.screenshot({ path: "test-results/kind-month.png" });
  await page.keyboard.press("Enter");
  expect(await last()).toMatchObject({ kind: "event", title: "Party", date: "2027-01-24", start: null });
});

test("A15 A card is deleted without opening it", async ({ context }) => {
  const page = await sample(context, "#/week/2027-01-06");
  const n = (await items(page)).length;
  const message = page.getByRole("region", { name: "Message" }), menu = page.locator(".card-menu .pop");
  // Delete or Backspace right after adding takes the new one away. Undo brings it back.
  for (const key of ["Delete", "Backspace"]) {
    const p = await spot(page, "2027-01-08", 1100);
    await page.mouse.click(p.x, p.y);
    await page.keyboard.type("Oops");
    await page.keyboard.press("Enter");
    await expect(page.locator(".block a:focus")).toContainText("Oops");
    expect(await items(page)).toHaveLength(n + 1);
    await page.keyboard.press(key);
    expect(await items(page)).toHaveLength(n);
  }
  await message.getByRole("button", { name: "Undo" }).click();
  expect(await items(page)).toHaveLength(n + 1);
  // A right-click opens a menu, and Escape or a click elsewhere only closes it.
  await block(page, "work").click({ button: "right", position: { x: 20, y: 10 } });
  await expect(menu).toBeVisible();
  await page.waitForTimeout(250); // until it has finished fading in
  await page.screenshot({ path: "test-results/card-menu.png" });
  expect((await new AxeBuilder({ page: page as never }).include(".card-menu").analyze()).violations).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await block(page, "work").click({ button: "right", position: { x: 20, y: 10 } });
  const p = await spot(page, "2027-01-09", 1100);
  await page.mouse.click(p.x, p.y);
  await expect(menu).toHaveCount(0);
  await expect(page.locator(".new-task")).toHaveCount(0);
  await block(page, "work").click({ button: "right", position: { x: 20, y: 10 } });
  await menu.getByRole("button", { name: "Delete" }).click();
  await expect(block(page, "work")).toHaveCount(0);
  await expect(page).toHaveURL(/#\/week/);
  // The sidebar, the month and the goal page have it too, and a repeating one still asks which.
  const first = page.locator('.sidebar [data-list="unscheduled"] .task').first();
  const id = (await first.getAttribute("data-row"))!;
  await first.click({ button: "right" });
  await menu.getByRole("button", { name: "Mark Done" }).click();
  expect(await page.evaluate((id) => window.help.store.items.get(id)!.done, id)).toBe(true);
  await goTo(page, "#/month/2027-01-06");
  const count = (await items(page)).length;
  await page.locator(".month-item", { hasText: "Oops" }).click({ button: "right" });
  await menu.getByRole("button", { name: "Delete" }).click();
  expect(await items(page)).toHaveLength(count - 1);
  await goTo(page, "#/goal/app");
  await page.locator("[data-card]").first().click({ button: "right" });
  await menu.getByRole("button", { name: "Open" }).click();
  await expect(page).toHaveURL(/#\/item\//);
  await expect(menu).toHaveCount(0);
  await goTo(page, "#/week/2027-01-06");
  const q = await spot(page, "2027-01-07", 1260);
  await page.mouse.click(q.x, q.y);
  await page.getByRole("button", { name: "Event", exact: true }).click();
  await page.keyboard.type("Standup every day");
  await page.keyboard.press("Enter");
  const repeating = (await items(page)).at(-1)!;
  await page.locator(`.cal [data-block="${repeating.id}"] a`).first().focus();
  await page.keyboard.press("Delete");
  await expect(page.getByRole("dialog")).toContainText("Which events");
  await page.getByRole("button", { name: "Cancel" }).click();
});

test("A16 Every other day, picked or typed", async ({ context }) => {
  let page = await sample(context, "#/item/stamps", undefined, [{ id: "stamps", title: "Water plants", date: "2027-01-06", start: 540 }, { id: "gym", kind: "event", title: "Gym", date: "2027-01-04", start: 1080, mins: 60, repeat: { freq: "day", every: 2 } }]);
  await page.getByLabel("Repeat", { exact: true }).selectOption({ label: "Every other day" });
  expect((await items(page)).find((i) => i.id === "stamps")!.repeat).toEqual({ freq: "day", every: 2 });
  await goTo(page, "#/week/2027-01-06");
  for (const [d, n] of [["04", 1], ["05", 0], ["06", 1], ["07", 0], ["08", 1], ["09", 0], ["10", 1]] as const) await expect(page.locator(`[data-col="2027-01-${d}"] [data-block="gym"]`)).toHaveCount(n);
  await goTo(page, "#/day/2027-01-06");
  const typed: [string, string, { freq: string; every: number }][] = [
    ["run every other day 7am", "run", { freq: "day", every: 2 }], ["read every second day", "read", { freq: "day", every: 2 }],
    ["stretch every 3 days", "stretch", { freq: "day", every: 3 }], ["bins every other monday", "bins", { freq: "week", every: 2 }],
    ["review every second week", "review", { freq: "week", every: 2 }], ["lift every day", "lift", { freq: "day", every: 1 }],
  ];
  for (const [text, title, repeat] of typed) {
    await page.getByRole("textbox", { name: "Add a task" }).fill(text);
    await page.keyboard.press("Enter");
    expect((await items(page)).at(-1), text).toMatchObject({ title, repeat, date: title === "bins" ? "2027-01-11" : "2027-01-06" });
  }
  // One that was typed and isn't in the list still shows as what it is.
  await goTo(page, `#/item/${(await items(page)).find((i) => i.title === "stretch")!.id}`);
  await expect(page.getByLabel("Repeat", { exact: true }).locator("option:checked")).toHaveText("Every 3 days");
  // Four days later it has come up every second day, done or not.
  page = await restart(page, "", "2027-01-11T12:00:00+11:00");
  expect((await items(page)).filter((i) => i.title === "Water plants").map((i) => i.date).sort()).toEqual(["2027-01-06", "2027-01-08", "2027-01-10"]);
});

test("A17 A milestone gets a day of its own", async ({ context }) => {
  const page = await sample(context, "#/gps/app/2");
  const list = async () => Object.fromEntries((await page.evaluate(() => window.help.store.goals.get("app")!.milestones)).map((m) => [m.id, [m.week, m.date ?? null]]));
  const when = (name: string) => page.getByRole("button", { name: `choose a date for ${name}` }), calendar = page.getByRole("dialog", { name: "Calendar" });
  // One with only a week opens on that week. Any month can be reached.
  await expect(when("First version online")).toContainText("Week of 18 Jan");
  await when("First version online").click();
  await expect(calendar.getByText("January 2027")).toBeVisible();
  await page.screenshot({ path: "test-results/milestone-date.png" });
  await calendar.getByRole("button", { name: "Next month" }).click();
  await calendar.getByRole("button", { name: "Friday 12 February" }).click();
  await expect(calendar).toHaveCount(0);
  await expect(when("First version online")).toContainText("Fri 12 Feb");
  expect((await list()).m2).toEqual(["2027-02-08", "2027-02-12"]);
  await page.keyboard.press("Control+z");
  expect((await list()).m2).toEqual(["2027-01-18", null]);
  // The keyboard alone is enough, and the goal page has the same.
  await goTo(page, "#/goal/app");
  await when("README finished").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(when("README finished")).toBeFocused();
  await expect(when("README finished")).toContainText(/Late, yesterday/);
  expect((await list()).m1).toEqual(["2027-01-04", "2027-01-05"]);
  await expect(page.locator(".sidebar")).toContainText("Behind");
  await page.screenshot({ path: "test-results/milestone-late.png" });
  // A new one follows the last, and typing its name still works.
  await page.getByRole("button", { name: "Add Milestone" }).click();
  await page.keyboard.type("Ten people use it");
  await expect(when("Ten people use it")).toContainText("Week of 25 Jan");
  // Another device on an older version moves only the week, and then the old day no longer counts.
  await page.evaluate(() => { const s = window.help.store, g = s.goals.get("app")!; s.save([{ tbl: "goals", id: "app", set: { milestones: g.milestones.map((m) => (m.id === "m1" ? { ...m, week: "2027-01-11" } : m)) } }]); });
  await expect(when("README finished")).toContainText("Next week");
});

test("A18 An update that needs no installer can wait until the window closes", async ({ context }) => {
  const page = await sample(context, "#/day/2027-01-08");
  await page.evaluate(() => {
    const w = window as never as Record<string, unknown>;
    w.asked = [];
    w.__TAURI_INTERNALS__ = { invoke: async (name: string, args: object) => void (w.asked as unknown[]).push([name, args]) };
  });
  const asked = () => page.evaluate(() => (window as never as { asked: unknown[] }).asked), update = page.getByRole("button", { name: "Update", exact: true }), dialog = page.getByRole("dialog");
  const offer = async (notes: string[]) => {
    await page.evaluate((notes) => window.help.setUi({ update: { version: "9.9.9", swaps: true, notes } }), notes);
    await update.click();
  };
  // Many notes scroll, and the buttons stay in view.
  await offer(Array.from({ length: 40 }, (_, k) => `Something new, number ${k + 1}, with enough words to need a second line.`));
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeInViewport({ ratio: 1 });
  expect((await new AxeBuilder({ page: page as never }).include(".dialog").analyze()).violations).toEqual([]);
  await page.keyboard.press("Escape");
  await offer(["Choose a date for each milestone.", "On Windows, updates no longer open an installer. Restart right away, or let the new version take over once you close Help."]);
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-results/update-notes.png" });
  await expect(dialog.getByRole("button")).toHaveText(["Restart Now", "When I Close It", "Cancel"]);
  await dialog.getByRole("button", { name: "When I Close It" }).click();
  await expect(page.getByText("Version 9.9.9 takes over when you close Help").first()).toBeVisible();
  await expect(update).toHaveCount(0);
  expect(await asked()).toEqual([["update_install", { later: true, page: "help-planner:day/2027-01-08" }]]);
  // Right away, it comes back to the same page.
  await offer([]);
  await dialog.getByRole("button", { name: "Restart Now" }).click();
  await expect.poll(asked).toHaveLength(2);
  expect((await asked())[1]).toEqual(["update_install", { later: false, page: "help-planner:day/2027-01-08" }]);
  // A release without notes never gets out.
  const notes = JSON.parse(readFileSync("notes.json", "utf8")) as Record<string, string[]>, { version } = JSON.parse(readFileSync("package.json", "utf8"));
  expect(notes[version]?.length, `notes.json says what is new in ${version}`).toBeGreaterThan(0);
});

test("A19 Settings is a list of short pages, and the list says how each one is set", async ({ context }) => {
  const page = await sample(context, "#/settings");
  const list = page.getByRole("navigation", { name: "Settings" }), line = (name: string) => list.getByRole("link", { name: new RegExp(`^${name}`) });
  await expect(page.locator("main h2")).toHaveText("General");
  await line("Planning").click();
  await expect(page).toHaveURL(/#\/settings\/planning$/);
  await expect(line("Planning")).toHaveAttribute("aria-current", "page");
  await expect(line("Planning")).not.toContainText("8 hr");
  await page.getByRole("switch", { name: "Daily limit" }).click();
  await expect(line("Planning")).toContainText("8 hr a day");
  await line("Notifications").focus();
  await page.keyboard.press("Enter");
  await page.getByRole("switch", { name: "Notifications on this PC" }).press("Space");
  await expect(line("Notifications")).toContainText("Off");
  // Every page fits an ordinary window, also in the dark, and nothing is cut off with the largest text in the smallest window.
  await page.getByRole("switch", { name: "Notifications on this PC" }).click();
  await page.evaluate(() => window.help.store.save([{ tbl: "settings", id: "me", set: { theme: "dark" } }]));
  const over = () => page.evaluate(() => { const e = document.querySelector("main.page")!; return [e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth]; });
  for (const part of ["general", "planning", "notifications"]) {
    await goTo(page, `#/settings/${part}`);
    expect((await over())[0], part).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `test-results/settings-${part}-dark.png` });
  }
  await page.evaluate(() => window.help.store.save([{ tbl: "settings", id: "me", set: { textSize: "larger" } }]));
  await page.setViewportSize({ width: 560, height: 480 });
  for (const part of ["general", "planning", "notifications"]) {
    await goTo(page, `#/settings/${part}`);
    expect((await over())[1], part).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `test-results/settings-${part}-small.png` });
  }
  // An unknown page opens the first one.
  await goTo(page, "#/settings/nothing");
  await expect(page.locator("main h2")).toHaveText("General");
});

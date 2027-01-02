import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, goTo, restart, sample, start, test } from "./helpers";
import { PHONE } from "./world";
import type { Item, Settings } from "../src/data/types";

/** The sample's "now" is Wednesday 6 January 2027, 12:40 pm. */
const plan = (page: Page, only = "") => page.evaluate((only) => window.help.plan().filter((r) => r.id.startsWith(only)), only);
const seed = (page: Page, items: Partial<Item>[]) => page.evaluate((i) => window.help.seed([], i), items);
const set = (page: Page, s: Partial<Settings>) => page.evaluate((s) => window.help.store.save([{ tbl: "settings", id: "me", set: s }]), s);
const times = async (page: Page, id: string) => (await plan(page, `${id}@`)).map((r) => `${r.at} ${r.body}`);

test("N1 The morning summary lists each day", async ({ context }) => {
  const page = await start(context);
  await seed(page, [
    { id: "a", title: "Stand-up", kind: "event", date: "2027-01-07", start: 540, mins: 15 },
    { id: "b", title: "Buy stamps", date: "2027-01-07" },
    { id: "c", title: "Essay", date: "2027-01-07", start: 600 },
    { id: "d", title: "Finished", date: "2027-01-07", done: true },
    { id: "e", title: "Late one", date: "2027-01-06" },
    { id: "f", title: "Water plants", date: "2027-01-06", start: 480, done: true, repeat: { freq: "day", every: 2 } },
  ]);
  const all = await plan(page, "morning@");
  // Today's has passed, and there is one for each of the next 30 days.
  expect(all).toHaveLength(30);
  expect(all[0]).toMatchObject({ at: "2027-01-07T08:00", until: "2027-01-07T18:00", title: "Thursday: 2 tasks and 1 event", body: "9 am: Stand-up\n10 am: Essay\nAny time: Buy stamps\n1 overdue", go: "#/day/2027-01-07" });
  // A repeating task is announced on days it hasn't been made for yet.
  expect(all[1]).toMatchObject({ title: "Friday: 1 task", body: "8 am: Water plants\n3 overdue" });
  expect(all[2]).toMatchObject({ title: "Saturday: nothing planned" });
  await set(page, { morning: 1290 });
  expect((await plan(page, "morning@"))[0]).toMatchObject({ at: "2027-01-06T21:30", until: "2027-01-06T23:59" });
  await set(page, { summary: false });
  expect(await plan(page, "morning@")).toEqual([]);
});

test("N9 The morning summary holds a whole busy day", async ({ context, browser }) => {
  const page = await start(context);
  const items = [
    ...Array.from({ length: 11 }, (_, k) => ({ id: `t${k}`, title: `Task ${k + 1}`, date: "2027-01-07", start: 540 + k * 60 })),
    ...["Buy stamps", "Return parcel", "Book dentist"].map((title, k) => ({ id: `a${k}`, title, date: "2027-01-07" })),
    ...Array.from({ length: 60 }, (_, k) => ({ id: `m${k}`, title: `${"Something long to do ".repeat(k ? 2 : 12)}${k}`, date: "2027-01-08", start: 300 + k * 15, importance: k === 56 || k === 59 ? "high" as const : k === 1 ? "low" as const : null })),
  ];
  await seed(page, items);
  const [thursday, friday] = await plan(page, "morning@");
  expect(thursday.title).toBe("Thursday: 14 tasks");
  expect(thursday.body.split("\n")).toEqual([...Array.from({ length: 11 }, (_, k) => `${k < 3 ? `${k + 9} am` : `${k === 3 ? 12 : k - 3} pm`}: Task ${k + 1}`), "Any time: Buy stamps, Return parcel, Book dentist"]);
  // Far more than a notification can hold. The most important stay, in the order of the day, and it says how much is left out.
  const lines = friday.body.split("\n");
  expect(friday.body.length).toBeLessThan(1210);
  expect(lines[0]).toMatch(/^5 am: .{119}…$/);
  expect(lines.at(-4)).toMatch(/^7 pm: .* 56$/);
  expect(lines.at(-3)).toMatch(/^7:45 pm: .* 59$/);
  expect(lines.at(-2)).toBe(`And ${60 - (lines.length - 2)} more`);
  expect(lines.at(-1)).toBe("14 overdue");
  expect(friday.body).not.toMatch(/ 1$/m);
  expect(lines.length).toBeLessThanOrEqual(15);
  // A phone shows ten lines. Task 11 is marked important, so the three without a time and the later ones make way for it.
  const other = await browser.newContext({ ...PHONE, timezoneId: "Australia/Sydney", locale: "en-AU" }), small = await start(other);
  await seed(small, items.map((i) => (i.id === "t10" ? { ...i, importance: "high" as const } : i)));
  expect((await plan(small, "morning@"))[0].body.split("\n")).toEqual([...Array.from({ length: 8 }, (_, k) => `${k < 3 ? `${k + 9} am` : `${k === 3 ? 12 : k - 3} pm`}: Task ${k + 1}`), "7 pm: Task 11", "And 5 more"]);
  await other.close();
  // Discord has more room.
  const there = await page.evaluate(() => window.help.plan(true).find((r) => r.id === "morning@2027-01-08")!.body);
  expect(there.length).toBeGreaterThan(friday.body.length + 300);
});

test("N2 Reminders follow importance, or the item's own times", async ({ context }) => {
  const page = await start(context);
  await seed(page, [
    { id: "low", title: "Low", date: "2027-01-08", start: 600, importance: "low" },
    { id: "normal", title: "Normal", date: "2027-01-08", start: 600, mins: 90 },
    { id: "high", title: "High", kind: "event", date: "2027-01-08", start: 30, importance: "high" },
    { id: "own", title: "Own", date: "2027-01-08", start: 600, importance: "high", alerts: [120, 0] },
    { id: "never", title: "Never", date: "2027-01-08", start: 600, alerts: [] },
    { id: "day", title: "Exam", kind: "event", date: "2027-01-08", importance: "high" },
    { id: "done", title: "Done", date: "2027-01-08", start: 600, done: true },
    { id: "past", title: "Past", date: "2027-01-06", start: 765 },
    { id: "old", title: "Saved before this existed", date: "2027-01-08", start: 600, importance: null },
  ]);
  expect(await times(page, "low")).toEqual([]);
  expect(await times(page, "normal")).toEqual(["2027-01-08T09:50 In 10 min, 10 to 11:30 am"]);
  // An hour before half past midnight is the day before.
  expect(await times(page, "high")).toEqual(["2027-01-07T00:30 Tomorrow, 12:30 to 1:30 am", "2027-01-07T23:30 In 1 hour, 12:30 to 1:30 am", "2027-01-08T00:20 In 10 min, 12:30 to 1:30 am"]);
  expect(await times(page, "own")).toEqual(["2027-01-08T08:00 In 2 hours, 10 to 10:30 am", "2027-01-08T10:00 Now, 10 to 10:30 am"]);
  expect(await times(page, "day")).toEqual(["2027-01-07T08:00 Tomorrow"]);
  for (const none of ["never", "done", "past"]) expect(await times(page, none), none).toEqual([]);
  expect(await times(page, "old")).toHaveLength(1);
  await set(page, { alerts: { normal: [30] } });
  expect(await times(page, "normal")).toEqual(["2027-01-08T09:30 In 30 min, 10 to 11:30 am"]);
  await set(page, { notify: false });
  expect(await plan(page)).toEqual([]);
});

test("N3 Repeats are announced on every day they fall on", async ({ context }) => {
  const page = await start(context);
  await seed(page, [
    { id: "class", title: "Class", kind: "event", date: "2027-01-01", start: 600, repeat: { freq: "week", every: 1 }, skip: ["2027-01-15"] },
    { id: "pills", title: "Pills", date: "2027-01-06", start: 540, done: true, repeat: { freq: "day", every: 1 } },
  ]);
  const got = await plan(page, "class@");
  expect(got.map((r) => r.at.slice(0, 10)).slice(0, 3)).toEqual(["2027-01-08", "2027-01-22", "2027-01-29"]);
  expect(got[0].go).toBe("#/item/class/2027-01-08");
  const pills = await plan(page, "pills@");
  expect(pills[0]).toMatchObject({ at: "2027-01-07T08:50", go: "#/day/2027-01-07" });
  expect(pills.length).toBeGreaterThan(29);
});

test("N4 The device gets a new list after a change, and a pressed notification opens its page", async ({ context }) => {
  const page = await sample(context, "#/week/2027-01-06");
  await page.evaluate(() => {
    const w = window as never as { lists: { id: string }[][]; press: (h: string) => void };
    w.lists = [];
    return window.help.startReminders({ set: (l) => void w.lists.push(l), allowed: () => true, ask: () => {}, opened: (go) => void (w.press = go) });
  });
  const lists = () => page.evaluate(() => (window as never as { lists: { id: string }[][] }).lists.map((l) => l.map((r) => r.id)));
  await expect.poll(async () => (await lists()).length).toBe(1);
  await page.evaluate(() => window.help.store.save([{ tbl: "items", id: "tutor", set: { alerts: [30] } }]));
  await expect.poll(async () => (await lists()).length).toBe(2);
  expect((await lists())[1]).toContain("tutor@2027-01-06@30");
  // A change that alters nothing to announce sends nothing.
  await page.evaluate(() => window.help.store.save([{ tbl: "items", id: "tutor", set: { notes: "x" } }]));
  await page.waitForTimeout(1200);
  expect(await lists()).toHaveLength(2);
  // A test notification survives a change made while it is on its way.
  await page.evaluate(() => window.help.sendTest());
  await page.evaluate(() => window.help.store.save([{ tbl: "items", id: "tutor", set: { alerts: [5] } }]));
  await expect.poll(async () => (await lists()).length).toBe(4);
  expect((await lists()).slice(2).map((l) => l[0]!.startsWith("test@"))).toEqual([true, true]);
  await page.evaluate(() => (window as never as { press: (h: string) => void }).press("#/item/tutor"));
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Email tutor");
});

test("N5 Importance and reminders are set on the card and in Settings", async ({ context }) => {
  let page = await sample(context, "#/item/tutor");
  const alerts = page.getByLabel("Reminders", { exact: true }).first();
  await expect(alerts).toHaveText("10 min before");
  await page.getByLabel("Importance").selectOption("high");
  await expect(alerts).toHaveText("1 day, 1 hr and 10 min before");
  await alerts.click();
  const list = page.getByRole("dialog", { name: "Reminders" });
  await list.getByRole("button", { name: "1 day before" }).click();
  await list.getByRole("button", { name: "At the start" }).click();
  await page.screenshot({ path: "test-results/alerts.png" });
  await page.keyboard.press("Escape");
  await expect(alerts).toHaveText("1 hr and 10 min before, and at the start");
  expect(await page.evaluate(() => window.help.store.items.get("tutor")!.alerts)).toEqual([60, 10, 0]);
  await alerts.click();
  await list.getByRole("button", { name: "Follow importance" }).click();
  expect(await page.evaluate(() => window.help.store.items.get("tutor")!.alerts)).toBe(null);
  await page.keyboard.press("Escape");

  await goTo(page, "#/settings");
  const box = page.getByRole("region", { name: "Notifications" });
  await box.getByLabel("Summary time").fill("7:15am");
  await box.getByLabel("Normal importance").click();
  await list.getByRole("button", { name: "30 min before" }).click();
  await page.keyboard.press("Escape");
  await expect(box.getByLabel("Normal importance")).toHaveText("30 min and 10 min before");
  await page.screenshot({ path: "test-results/notify-settings.png" });
  expect((await new AxeBuilder({ page: page as never }).analyze()).violations.map((v) => `${v.id} ${v.nodes[0].html}`)).toEqual([]);
  page = await restart(page, "#/settings");
  await expect(page.getByLabel("Summary time")).toHaveValue("7:15 am");
  await page.getByRole("group", { name: "Notifications on this PC" }).getByRole("button", { name: "Off" }).click();
  await expect(page.getByLabel("Summary time")).toHaveCount(0);
  expect(await page.evaluate(() => window.help.plan().length)).toBe(0);
});

test("N6 A planner from before notifications opens, and asks its paired device for everything again", async ({ context }) => {
  let page = await sample(context);
  await page.evaluate(async () => {
    const s = window.help.store as unknown as { driver: { batch(s: unknown[]): Promise<void> }; save(e: unknown[]): void; setNote(k: string, v: string): Promise<void> };
    s.save([{ tbl: "settings", id: "me", set: { name: "Sam", deleted: false } }]);
    await s.setNote("seen:phone", "40");
    await s.driver.batch(["ALTER TABLE items DROP COLUMN importance", "ALTER TABLE items DROP COLUMN alerts", "ALTER TABLE settings DROP COLUMN morning"].map((sql) => ({ sql, args: [] })));
  });
  page = await restart(page, "#/settings");
  await expect(page.getByLabel("Summary time")).toHaveValue("8 am");
  expect(await page.evaluate(() => window.help.store.note("seen:phone"))).toBe(null);
  await page.getByRole("button", { name: "Off" }).first().click();
  await page.evaluate(() => window.help.store.flush());
  expect(await page.evaluate(() => window.help.store.failed)).toBe(null);
});

test("N7 Done and Snooze on a notification reach the right task", async ({ context }) => {
  const page = await start(context);
  await seed(page, [
    { id: "tutor", title: "Email tutor", date: "2027-01-06", start: 960 },
    { id: "class", title: "Class", kind: "event", date: "2026-12-30", start: 840, mins: 60, repeat: { freq: "week", every: 1 } },
    { id: "pills", title: "Pills", date: "2027-01-05", start: 540, repeat: { freq: "day", every: 1 } },
    { id: "form", title: "Form", date: "2027-01-07", importance: "high" },
  ]);
  const ids = async () => (await page.evaluate(() => window.help.listFor({}))).filter((r) => r.id.endsWith("@again")).map((r) => `${r.at} ${r.title}: ${r.body}`);
  const press = (what: string, ref: string) => page.evaluate((h) => window.help.pressed(h), `#/${what}/${ref}`);
  // A task can be done. An event can only come back later, and the morning summary has no buttons.
  const all = await plan(page);
  expect(all.find((r) => r.id.startsWith("tutor@"))).toMatchObject({ ref: "tutor/2027-01-06", task: true, again: "Today, 4 to 4:30 pm" });
  expect(all.find((r) => r.id.startsWith("class@2027-01-06"))).toMatchObject({ ref: "class/2027-01-06", task: false });
  expect(all.find((r) => r.id.startsWith("morning@"))!.ref).toBeUndefined();
  expect(await press("snooze", "tutor/2027-01-06")).toBe(true);
  expect(await press("snooze", "class/2027-01-06")).toBe(true);
  expect(await ids()).toEqual(["2027-01-06T12:50:00 Email tutor: Today, 4 to 4:30 pm", "2027-01-06T12:50:00 Class: Today, 2 to 3 pm"]);
  // Snoozing again moves it rather than adding a second one.
  await page.clock.setFixedTime(new Date("2027-01-06T12:45:00+11:00"));
  await press("snooze", "tutor/2027-01-06");
  expect(await ids()).toEqual(["2027-01-06T12:50:00 Class: Today, 2 to 3 pm", "2027-01-06T12:55:00 Email tutor: Today, 4 to 4:30 pm"]);
  // Done also silences what was snoozed, and can be undone.
  await press("done", "tutor/2027-01-06");
  expect(await page.evaluate(() => window.help.store.items.get("tutor"))).toMatchObject({ done: true });
  expect(await ids()).toEqual(["2027-01-06T12:50:00 Class: Today, 2 to 3 pm"]);
  await page.evaluate(() => window.help.store.undo());
  expect(await page.evaluate(() => window.help.store.items.get("tutor"))).toMatchObject({ done: false });
  // So does moving or deleting it.
  await page.evaluate(() => window.help.store.save([{ tbl: "items", id: "tutor", set: { date: "2027-01-09" } }, { tbl: "items", id: "class", set: { skip: ["2027-01-06"] } }]));
  expect(await ids()).toEqual([]);
  // Done on a day's copy of a repeating task finishes that copy only, also when it hadn't been made yet.
  await press("done", "pills/2027-01-06");
  const pills = () => page.evaluate(() => [...window.help.store.items.values()].filter((i) => i.title === "Pills").map((i) => `${i.date} ${i.done}`).sort());
  expect(await pills()).toEqual(["2027-01-05 false", "2027-01-06 true"]);
  // Android keeps what was done until the planner has saved it. Something gone or already done is passed over.
  const taken = await page.evaluate(async () => {
    const list = [{ ref: "form/2027-01-07", at: "2027-01-06T01:00:00Z" }, { ref: "pills/2027-01-06", at: "2027-01-06T01:10:00Z" }, { ref: "gone/2027-01-06", at: "2027-01-06T01:00:00Z" }];
    let n = 0;
    await window.help.takeAnswers({ read: () => JSON.stringify(list), taken: (k) => void (n += k) });
    return n;
  });
  expect(taken).toBe(3);
  expect(await page.evaluate(() => window.help.store.items.get("form"))).toMatchObject({ done: true, doneAt: "2027-01-06T01:00:00Z" });
  // Anything else is a page to open.
  expect(await press("item", "form")).toBe(false);
  expect(await press("done", "form")).toBe(false);
});

test("N8 In quiet hours ordinary reminders wait, and nothing is lost", async ({ context }) => {
  const page = await start(context, "#/settings");
  const box = page.getByRole("region", { name: "Notifications" }), quiet = box.getByRole("group", { name: "Quiet hours" });
  await expect(box.getByLabel("Quiet from")).toHaveCount(0);
  await seed(page, [
    { id: "call", title: "Call", kind: "event", date: "2027-01-08", start: 425, mins: 30 },
    { id: "run", title: "Run", kind: "event", date: "2027-01-08", start: 390, mins: 60 },
    { id: "film", title: "Film", kind: "event", date: "2027-01-08", start: 1325, mins: 30 },
    { id: "late", title: "Night bus", kind: "event", date: "2027-01-09", start: 5, mins: 30 },
    { id: "tonight", title: "Sleep", kind: "event", date: "2027-01-07", start: 60, mins: 30 },
    { id: "own", title: "Flight", kind: "event", date: "2027-01-08", start: 360, mins: 60, alerts: [30] },
    { id: "high", title: "Exam", kind: "event", date: "2027-01-08", start: 360, mins: 60, importance: "high" },
    { id: "noon", title: "Lunch", kind: "event", date: "2027-01-08", start: 720, mins: 60 },
  ]);
  const high = await times(page, "high");
  expect(await times(page, "call")).toEqual(["2027-01-08T06:55 In 10 min, 7:05 to 7:35 am"]);
  await quiet.getByRole("button", { name: "On" }).click();
  await expect(box.getByLabel("Quiet from")).toHaveValue("10 pm");
  await expect(box.getByLabel("Quiet until")).toHaveValue("7 am");
  // It waits for the morning when that is early enough, and otherwise comes the evening before.
  expect(await times(page, "call")).toEqual(["2027-01-08T07:00 Today, 7:05 to 7:35 am"]);
  expect(await times(page, "run")).toEqual(["2027-01-07T22:00 Tomorrow, 6:30 to 7:30 am"]);
  expect(await times(page, "late")).toEqual(["2027-01-08T22:00 Tomorrow, 12:05 to 12:35 am"]);
  // Outside the quiet hours, set by hand, or important: on time.
  expect(await times(page, "film")).toEqual(["2027-01-08T21:55 In 10 min, 10:05 to 10:35 pm"]);
  expect(await times(page, "own")).toEqual(["2027-01-08T05:30 In 30 min, 6 to 7 am"]);
  expect(await times(page, "high")).toEqual(high);
  expect(await times(page, "noon")).toEqual(["2027-01-08T11:50 In 10 min, 12 to 1 pm"]);
  // Two usual reminders that meet at the same moment come as one.
  await set(page, { alerts: { normal: [10, 20] } });
  expect(await times(page, "run")).toEqual(["2027-01-07T22:00 Tomorrow, 6:30 to 7:30 am"]);
  await set(page, { alerts: null });
  // Once the quiet hours have begun it is too late to come before them, so it comes on time.
  await page.clock.setFixedTime(new Date("2027-01-06T23:30:00+11:00"));
  expect(await times(page, "tonight")).toEqual(["2027-01-07T00:50 In 10 min, 1 to 1:30 am"]);
  // Quiet hours in the daytime work the same way.
  await box.getByLabel("Quiet from").fill("9am");
  await box.getByLabel("Quiet until").fill("11:55am");
  await page.keyboard.press("Enter");
  expect(await times(page, "noon")).toEqual(["2027-01-08T11:55 Today, 12 to 1 pm"]);
  expect(await times(page, "call")).toEqual(["2027-01-08T06:55 In 10 min, 7:05 to 7:35 am"]);
  await page.screenshot({ path: "test-results/quiet.png" });
  expect((await new AxeBuilder({ page: page as never }).analyze()).violations.map((v) => v.id)).toEqual([]);
  // The same hour twice means none.
  await set(page, { quietFrom: 540, quietTo: 540 });
  expect(await times(page, "noon")).toEqual(["2027-01-08T11:50 In 10 min, 12 to 1 pm"]);
});

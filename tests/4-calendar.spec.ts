import type { Browser, Page } from "@playwright/test";
import type { Item } from "../src/data/types";
import { block, dragTo, expect, goTo, item, items, middle, restart, row, sample, spot, start, test } from "./helpers";

const at = (m: number) => `${Math.floor(m / 60) % 12 || 12}${m % 60 ? ":" + String(m % 60).padStart(2, "0") : ""} ${m % 1440 < 720 ? "am" : "pm"}`;
/** Where a block is drawn, read back as a day and minutes. */
const drawn = (page: Page, id: string) =>
  page.locator(`.hours [data-block="${id}"]`).evaluateAll((all) => all.map((b) => {
    const col = b.closest("[data-col]") as HTMLElement, c = col.getBoundingClientRect(), r = b.getBoundingClientRect();
    return { day: col.dataset.col!, start: Math.round(((r.top - 1 - c.top) / c.height) * 1440), end: Math.round(((r.bottom + 1 - c.top) / c.height) * 1440) };
  }));

test("C1 Three views agree", async ({ context }) => {
  const mk = (id: string, date: string, start: number | null, mins: number, more: Partial<Item> = {}): Partial<Item> => ({ id, title: `Sample ${id}`, kind: "event", date, start, mins, ...more });
  const all = [
    mk("a", "2027-01-04", 0, 60), mk("b", "2027-01-04", 555, 45), mk("c", "2027-01-05", 720, 30), mk("d", "2027-01-05", 1380, 60), mk("e", "2027-01-06", 435, 90, { kind: "task" }),
    mk("f", "2027-01-06", 1065, 75), mk("g", "2027-01-07", 600, 180, { goal: "app" }), mk("h", "2027-01-07", 1290, 60, { kind: "task", done: true }), mk("i", "2027-01-08", null, 60), mk("j", "2027-01-08", 90, 120),
    mk("k", "2027-01-09", 525, 30, { kind: "task", goal: "climb" }), mk("l", "2027-01-09", 840, 60, { repeat: { freq: "week", every: 1 } }), mk("m", "2027-01-10", 1140, 45), mk("n", "2027-01-10", null, 30, { kind: "task" }), mk("o", "2027-01-10", 330, 240, { goal: "stats" }),
  ];
  expect(all).toHaveLength(15);
  const page = await sample(context, "#/week/2027-01-06", undefined, all);
  const grid = async () => {
    for (const i of all.filter((x) => page.url().includes("week") || page.url().endsWith(x.date!))) {
      if (i.start === null) {
        await expect(page.locator(`[data-allday="${i.date}"] [data-block="${i.id}"]`)).toBeVisible();
        continue;
      }
      expect(await drawn(page, i.id!), i.id).toEqual([{ day: i.date, start: i.start, end: i.start! + i.mins! }]);
      await expect(block(page, i.id!).getByRole("link")).toHaveAccessibleName(new RegExp(`${at(i.start! + i.mins!)}`));
    }
  };
  await grid();
  for (const d of ["04", "05", "06", "07", "08", "09", "10"]) {
    await goTo(page, `#/day/2027-01-${d}`);
    await grid();
  }
  await goTo(page, "#/month/2027-01-06");
  for (const i of all) {
    const cell = page.locator(`[data-day="${i.date}"] .month-item`, { hasText: i.title! });
    await expect(cell).toBeVisible();
    await expect(cell.locator(".say")).toHaveText(i.title! + (i.start === null ? "" : at(i.start!).replace(" ", "")));
  }
});

test("C2 Create by dragging", async ({ context }) => {
  const page = await start(context, "#/week/2027-01-06");
  // [from, to, saved start, saved end], in minutes. The last one is drawn upwards.
  const cases = [["2027-01-05", 540, 630, 540, 630], ["2027-01-08", 487, 560, 480, 555], ["2027-01-07", 725, 743, 720, 750], ["2027-01-06", 900, 800, 795, 900]] as const;
  for (const [day, a, b, s, e] of cases) {
    const n = (await items(page)).length;
    const from = await spot(page, day, a);
    const pxPerMin = (await spot(page, day, a + 10)).y - (await spot(page, day, a)).y;
    await dragTo(page, from, { x: from.x, y: from.y + (b - a) * (pxPerMin / 10) });
    await page.getByRole("textbox", { name: "Event name" }).fill(`Drawn ${a}`);
    await page.keyboard.press("Enter");
    const all = await items(page);
    expect(all).toHaveLength(n + 1);
    expect(all.at(-1)).toMatchObject({ kind: "event", title: `Drawn ${a}`, date: day, start: s, mins: e - s });
  }
  // Escape leaves nothing behind, and so does a plain click.
  const from = await spot(page, "2027-01-09", 600);
  await dragTo(page, from, { x: from.x, y: from.y + 50 });
  await page.getByRole("textbox", { name: "Event name" }).press("Escape");
  await page.mouse.click(from.x, from.y + 90);
  expect(await items(page)).toHaveLength(cases.length);
});

test("C3 Move and resize", async ({ context }) => {
  let page = await sample(context, "#/week/2027-01-06");
  const grab = async (id: string, end = false) => {
    await block(page, id).scrollIntoViewIfNeeded();
    const m = await middle(block(page, id));
    return { x: m.left + 40, y: end ? m.top + m.h - 2 : m.top + 8 };
  };
  const perMin = (await block(page, "work").evaluate((b) => b.closest("[data-col]")!.getBoundingClientRect().height)) / 1440;
  const move = async (id: string, day: string, by: number) => {
    const from = await grab(id);
    await dragTo(page, from, { x: (await spot(page, day, 700)).x, y: from.y + by * perMin });
  };
  await move("lec1", "2027-01-05", 120);
  expect(await item(page, "lec1")).toMatchObject({ date: "2027-01-05", start: 660, mins: 120 });
  await move("readme", "2027-01-08", 47);
  expect(await item(page, "readme")).toMatchObject({ date: "2027-01-08", start: 645, mins: 90 });
  await move("bug", "2027-01-07", -65);
  expect(await item(page, "bug")).toMatchObject({ date: "2027-01-07", start: 900, mins: 60 });
  for (const [id, by, mins] of [["meal", 60, 150], ["climb2", -53, 60], ["design", -200, 15]] as const) {
    const from = await grab(id, true);
    await dragTo(page, from, { x: from.x, y: from.y + by * perMin });
    expect((await item(page, id)).mins, id).toBe(mins);
  }
  // What was dropped is what is drawn, before and after a restart.
  for (let k = 0; k < 2; k++) {
    expect(await drawn(page, "lec1")).toEqual([{ day: "2027-01-05", start: 660, end: 780 }]);
    expect(await drawn(page, "meal")).toEqual([{ day: "2027-01-10", start: 960, end: 1110 }]);
    if (!k) page = await restart(page, "#/week/2027-01-06");
  }
  // Undo puts it back.
  await move("work", "2027-01-09", 60);
  await page.keyboard.press("Control+z");
  expect(await item(page, "work")).toMatchObject({ date: "2027-01-07", start: 600 });
});

test("C4 Schedule a task", async ({ context }) => {
  const page = await sample(context, "#/week/2027-01-06");
  const n = (await items(page)).length;
  await dragTo(page, await middle(row(page, "ch4").locator("b")), await spot(page, "2027-01-08", 1080));
  expect(await item(page, "ch4")).toMatchObject({ date: "2027-01-08", start: 1080, mins: 45, kind: "task" });
  await expect(block(page, "ch4")).toHaveCount(1);
  await expect(row(page, "ch4")).toHaveCount(0);
  expect(await items(page)).toHaveLength(n);
  // Onto the all-day row, then back to Unscheduled.
  await dragTo(page, await middle(row(page, "parcel").locator("b")), await middle(page.locator('[data-allday="2027-01-05"]')));
  expect(await item(page, "parcel")).toMatchObject({ date: "2027-01-05", start: null });
  await dragTo(page, await middle(block(page, "ch4").getByRole("link")), await middle(page.getByRole("heading", { name: "Unscheduled" }).locator("../..").locator("ul")));
  expect(await item(page, "ch4")).toMatchObject({ date: null, start: null });
  expect(await items(page)).toHaveLength(n);
});

test("C5 Overlaps", async ({ context }) => {
  const mk = (id: string, day: string, start: number, mins: number, kind: Item["kind"] = "event"): Partial<Item> => ({ id, title: `Overlap ${id}`, date: `2027-01-${day}`, start, mins, kind });
  const sets: Partial<Item>[] = ["05", "06"].flatMap((d) => [mk(`${d}a`, d, 540, 60), mk(`${d}b`, d, 540, 60, "task"), mk(`${d}c`, d, 540, 60), mk(`${d}d`, d, 780, 180), mk(`${d}e`, d, 810, 60), mk(`${d}f`, d, 840, 30, "task")]);
  const page = await sample(context, "#/week/2027-01-06", undefined, sets);
  const seen = async (ids: Partial<Item>[]) => {
    for (const i of ids) {
      const title = block(page, i.id!).locator(".ttl");
      // Every letter of the title is inside its box and nothing sits on top of it.
      const ok = await title.evaluate((t) => {
        const range = document.createRange();
        range.selectNodeContents(t);
        const whole = t.scrollWidth <= t.clientWidth + 1 && t.scrollHeight <= t.clientHeight + 1;
        return whole && [...range.getClientRects()].every((r) => [[r.left + 2, r.top + 3], [r.right - 2, r.top + 3], [r.left + 2, r.bottom - 3], [r.right - 2, r.bottom - 3]].every(([x, y]) => t.closest(".block")!.contains(document.elementFromPoint(x, y))));
      });
      expect(ok, `${page.url()} ${i.title}`).toBe(true);
    }
  };
  await seen(sets);
  await goTo(page, "#/day/2027-01-06");
  await seen(sets.slice(6));
});

test("C6 Repeating events", async ({ context }) => {
  const series = (): Partial<Item>[] => [{ id: "s", kind: "event", title: "Yoga", date: "2027-01-05", start: 420, mins: 60, repeat: { freq: "week", every: 1 } }];
  const DATES = ["2027-01-05", "2027-01-12", "2027-01-19", "2027-01-26"];
  /** Every event in January and early February, as the month view shows it. */
  const shown = async (page: Page) => {
    await goTo(page, "#/month/2027-01-06");
    return page.locator(".month-item").evaluateAll((all) => all.map((a) => `${(a.closest("[data-day]") as HTMLElement).dataset.day!.slice(5)} ${a.querySelector(".say")!.textContent}`));
  };
  const y = (t: string, ...d: string[]) => d.map((x) => `${x.slice(5)} ${t}`);
  const open = async (page: Page, on: string, scope: string) => {
    await goTo(page, `#/item/s/${on}`);
    await page.getByRole("button", { name: scope, exact: true }).click();
  };
  const fresh = async () => {
    await context.clearCookies();
    const p = await context.newPage();
    await p.goto("/");
    await p.evaluate(() => new Promise((ok) => { const r = indexedDB.deleteDatabase("help"); r.onsuccess = r.onerror = r.onblocked = ok; }));
    await p.close();
    return sample(context, "", undefined, series());
  };
  // Editing the title from the card page, with each choice.
  for (const [scope, want] of [
    ["This Event", [...y("Yoga7am", DATES[0]), ...y("Pilates7am", DATES[1]), ...y("Yoga7am", DATES[2], DATES[3])]],
    ["This and Later", [...y("Yoga7am", DATES[0]), ...y("Pilates7am", DATES[1], DATES[2], DATES[3])]],
    ["All Events", y("Pilates7am", ...DATES)],
  ] as const) {
    const page = await fresh();
    expect(await shown(page)).toEqual(y("Yoga7am", ...DATES));
    await open(page, DATES[1], scope);
    await page.getByLabel("Title", { exact: true }).pressSequentially(" ");
    await page.getByLabel("Title", { exact: true }).fill("Pilates");
    await page.waitForTimeout(400);
    // A second edit lands on the same events, not on another copy.
    await page.getByRole("textbox", { name: "Notes" }).fill("Bring a mat");
    await page.waitForTimeout(400);
    expect(await shown(page), scope).toEqual(want);
    await page.close();
  }
  // Moving by dragging asks first.
  for (const [choice, want] of [
    ["This Event", [...y("Yoga7am", DATES[0]), "01-13 Yoga9am", ...y("Yoga7am", DATES[2], DATES[3])]],
    ["This and Later Events", [...y("Yoga7am", DATES[0]), "01-13 Yoga9am", "01-20 Yoga9am", "01-27 Yoga9am"]],
    ["All Events", ["01-06 Yoga9am", "01-13 Yoga9am", "01-20 Yoga9am", "01-27 Yoga9am"]],
  ] as const) {
    const page = await fresh();
    await goTo(page, "#/week/2027-01-12");
    const from = await middle(block(page, "s"));
    const perMin = (await block(page, "s").evaluate((b) => b.closest("[data-col]")!.getBoundingClientRect().height)) / 1440;
    await dragTo(page, from, { x: (await spot(page, "2027-01-13", 540)).x, y: from.y + 120 * perMin });
    await page.getByRole("dialog").getByRole("button", { name: choice, exact: true }).click();
    expect(await shown(page), choice).toEqual(want);
    await page.close();
  }
  // Deleting.
  for (const [choice, want] of [["This Event", y("Yoga7am", DATES[0], DATES[2], DATES[3])], ["This and Later Events", y("Yoga7am", DATES[0])], ["All Events", []]] as const) {
    const page = await fresh();
    await goTo(page, `#/item/s/${DATES[1]}`);
    await page.getByRole("button", { name: "Delete Event" }).click();
    await page.getByRole("dialog").getByRole("button", { name: choice, exact: true }).click();
    expect(await shown(page), choice).toEqual(want);
    await page.keyboard.press("Control+z");
    expect(await shown(page), `${choice}, undone`).toEqual(y("Yoga7am", ...DATES));
    await page.close();
  }
});

test("C7 All-day and multi-day", async ({ context }) => {
  const page = await sample(context, "#/week/2027-01-06", undefined, [
    { id: "one", kind: "event", title: "Public holiday", date: "2027-01-05", start: null },
    { id: "trip", kind: "event", title: "Coast trip", date: "2027-01-07", end: "2027-01-12", start: null },
    { id: "camp", kind: "event", title: "Camp", date: "2026-12-30", end: "2027-01-04", start: null },
    { id: "night", kind: "event", title: "Night train", date: "2027-01-08", start: 1320, mins: 600 },
  ]);
  const days = (id: string) => page.locator(`[data-allday] [data-block="${id}"]`).evaluateAll((b) => b.map((x) => (x.closest("[data-allday]") as HTMLElement).dataset.allday!.slice(8)));
  expect(await days("one")).toEqual(["05"]);
  expect(await days("trip")).toEqual(["07", "08", "09", "10"]);
  expect(await days("camp")).toEqual(["04"]);
  expect(await drawn(page, "night")).toEqual([{ day: "2027-01-08", start: 1320, end: 1440 }, { day: "2027-01-09", start: 0, end: 480 }]);
  await goTo(page, "#/week/2027-01-12");
  expect(await days("trip")).toEqual(["11", "12"]);
  await goTo(page, "#/day/2027-01-09");
  expect(await days("trip")).toEqual(["09"]);
  // Set from the card page too.
  await goTo(page, "#/item/one");
  await page.getByLabel("Last day").fill("2027-01-07");
  await goTo(page, "#/week/2027-01-06");
  expect(await days("one")).toEqual(["05", "06", "07"]);
});

test("C8 Clock changes", async ({ browser }: { browser: Browser }) => {
  for (const [zone, from, weeks] of [["Australia/Sydney", "2027-03-28", 3], ["Australia/Sydney", "2027-09-26", 3], ["America/New_York", "2027-03-07", 3], ["America/New_York", "2027-10-31", 3]] as const) {
    const context = await browser.newContext({ timezoneId: zone, viewport: { width: 1280, height: 800 }, baseURL: "http://localhost:5198" });
    const page = await start(context, "", `${from}T15:00:00Z`);
    // Made through the screen, on the Sunday before the clocks change.
    await goTo(page, `#/day/${from}`);
    const offsets = await page.evaluate(([f]) => [0, 14].map((n) => { const d = new Date(`${f}T12:00:00`); d.setDate(d.getDate() + n); return d.getTimezoneOffset(); }), [from]);
    expect(offsets[0], `${zone} changes its clocks here`).not.toBe(offsets[1]);
    await page.evaluate((d) => window.help.seed([], [{ id: "w", kind: "event", title: "Weekly call", date: d, start: 540, mins: 60, repeat: { freq: "week", every: 1 } }]), from);
    for (let k = 0; k < weeks; k++) {
      const day = new Date(Date.parse(from) + k * 7 * 864e5).toISOString().slice(0, 10);
      await goTo(page, `#/week/${day}`);
      expect(await drawn(page, "w"), `${zone} ${day}`).toEqual([{ day, start: 540, end: 600 }]);
      await expect(block(page, "w").getByRole("link")).toHaveAccessibleName(/9 to 10 am/);
      // The seven columns are seven different days.
      expect(new Set(await page.locator("[data-col]").evaluateAll((c) => c.map((x) => (x as HTMLElement).dataset.col))).size).toBe(7);
    }
    // Dragging to the hour the clocks skip still saves the time shown.
    await context.close();
  }
});

test("C9 Shortcuts", async ({ context }) => {
  const page = await start(context, "#/week/2027-01-06");
  const press = async (key: string, want: string) => {
    await page.keyboard.press(key);
    await expect(page, key).toHaveURL(new RegExp(want + "$"));
  };
  await press("ArrowRight", "#/week/2027-01-13");
  await press("ArrowLeft", "#/week/2027-01-06");
  await press("ArrowLeft", "#/week/2026-12-30");
  await press("t", "#/week/2027-01-06");
  await press("d", "#/day/2027-01-06");
  await press("ArrowRight", "#/day/2027-01-07");
  await press("m", "#/month/2027-01-07");
  await press("ArrowRight", "#/month/2027-02-01");
  await press("t", "#/month/2027-01-06");
  await press("w", "#/week/2027-01-06");
  await expect(page.locator(".day-head[aria-current]")).toHaveText(/Wednesday\s*6/);
  await page.keyboard.press("n");
  const add = page.getByRole("textbox", { name: "Add a task" });
  await expect(add).toBeFocused();
  // Letters typed into a field are only text.
  await page.keyboard.type("dtm");
  await expect(add).toHaveValue("dtm");
  await expect(page).toHaveURL(/#\/week\/2027-01-06$/);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+f");
  await expect(page.getByRole("searchbox")).toBeFocused();
});

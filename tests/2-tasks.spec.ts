import type { Item } from "../src/data/types";
import { dragTo, expect, goTo, item, items, middle, restart, row, sample, start, test, titles } from "./helpers";

const list = (page: import("@playwright/test").Page, name: string) => titles(page.locator(`[data-list="${name}"]`));

test("T1 Add a task", async ({ context }) => {
  const page = await start(context, "#/day/2027-01-06");
  await page.getByRole("textbox", { name: "Add a task" }).fill("Water the ferns");
  await page.keyboard.press("Enter");
  await expect(page.locator('[data-list="unscheduled"]').getByText("Water the ferns")).toBeVisible();
  const all = await items(page);
  expect(all).toHaveLength(1);
  expect(all[0]).toMatchObject({ title: "Water the ferns", kind: "task", date: null, start: null, goal: null });
});

test("T2 Quick add", async ({ context }) => {
  const page = await sample(context, "#/day/2027-01-06", undefined, []);
  const week = { freq: "week" as const, every: 1 };
  const phrases: [string, Partial<Item>][] = [
    ["gym tomorrow 6pm #climb", { title: "gym", date: "2027-01-07", start: 1080, goal: "climb" }],
    ["buy milk", { title: "buy milk", date: null, start: null, goal: null }],
    ["call mum today 7:30pm", { title: "call mum", date: "2027-01-06", start: 1170 }],
    ["dentist 14 jan at 9.15am", { title: "dentist", date: "2027-01-14", start: 555 }],
    ["submit essay friday 90 min #stats", { title: "submit essay", date: "2027-01-08", start: null, mins: 90, goal: "stats" }],
    ["standup every monday 9am 15 min", { title: "standup", date: "2027-01-11", start: 540, mins: 15, repeat: week }],
    ["read chapter 4 for 45 minutes", { title: "read chapter 4", date: null, mins: 45 }],
    ["lunch with Ana next tuesday noon", { title: "lunch with Ana", date: "2027-01-12", start: 720 }],
    ["pay rent every month", { title: "pay rent", date: "2027-01-06", start: null, repeat: { freq: "month", every: 1, day: 6 } }],
    ["review draft in 3 days 14:30 1h 30m", { title: "review draft", date: "2027-01-09", start: 870, mins: 90 }],
    ["renew passport 2 february 2028", { title: "renew passport", date: "2028-02-02", start: null }],
    ["fix bug #unknown on sunday", { title: "fix bug #unknown", date: "2027-01-10", goal: null }],
  ];
  for (const [text, want] of phrases) {
    await page.getByRole("textbox", { name: "Add a task" }).fill(text);
    await page.keyboard.press("Enter");
    const made = (await items(page)).at(-1)!;
    expect(made, text).toMatchObject(want);
  }
  expect(await items(page)).toHaveLength(12);
});

test("T3 Complete and undo", async ({ context }) => {
  const page = await sample(context, "#/day/2027-01-06");
  const before = await list(page, "day");
  expect(before).toEqual(["Buy stamps", "Finish project README", "Email tutor", "Climbing session"]);
  await row(page, "tutor").getByRole("checkbox").check();
  await expect(page.locator('[data-list="done"]').getByText("Email tutor")).toBeVisible();
  expect(await list(page, "day")).toEqual(["Buy stamps", "Finish project README", "Climbing session"]);
  await row(page, "tutor").getByRole("checkbox").uncheck();
  await expect(page.locator('[data-list="day"]').getByText("Email tutor")).toBeVisible();
  expect(await list(page, "day")).toEqual(before);
  // The same for a task with no date, using Undo.
  const loose = await list(page, "unscheduled");
  await row(page, "ch4").getByRole("checkbox").click();
  await expect(row(page, "ch4")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(row(page, "ch4")).toBeVisible();
  expect(await list(page, "unscheduled")).toEqual(loose);
});

test("T4 Right list", async ({ context }) => {
  const d = { done: true, doneAt: "2027-01-06T01:00:00Z" };
  const cases: [string, Partial<Item>][] = [
    ["overdue", { date: "2027-01-05" }], ["overdue", { date: "2026-12-31", start: 600 }], ["overdue", { date: "2026-02-28" }], ["overdue", { date: "2027-01-04", start: 1410 }], ["overdue", { date: "2027-01-05", repeat: { freq: "day", every: 1 } }],
    ["day", { date: "2027-01-06" }], ["day", { date: "2027-01-06", start: 0 }], ["day", { date: "2027-01-06", start: 540 }], ["day", { date: "2027-01-06", start: 1425 }], ["day", { date: "2027-01-06", repeat: { freq: "week", every: 1 } }], ["day", { date: "2027-01-06", goal: "app" }],
    ["done", { date: "2027-01-06", ...d }], ["done", { date: "2027-01-06", start: 480, ...d }], ["done", { date: "2027-01-06", start: 1200, ...d, goal: "climb" }],
    ["unscheduled", {}], ["unscheduled", { goal: "stats" }], ["unscheduled", { mins: 240 }],
    ["none", { date: "2027-01-07" }], ["none", { date: "2027-01-05", ...d }], ["none", { ...d }],
  ];
  const page = await sample(context, "#/day/2027-01-06", undefined, cases.map(([, i], k) => ({ id: `c${k}`, title: `Case ${k}`, ...i })));
  let right = 0;
  for (const [k, [want]] of cases.entries()) {
    const at = await page.locator(`[data-row="c${k}"]`).evaluateAll((r) => r.map((x) => (x.closest("[data-list]") as HTMLElement).dataset.list));
    expect(at, `Case ${k}`).toEqual(want === "none" ? [] : [want]);
    right++;
  }
  expect(right).toBe(20);
  await expect(page.getByRole("region", { name: "Overdue" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Today" })).toBeVisible();
});

test("T5 Reorder", async ({ context }) => {
  let page = await sample(context, "#/day/2027-01-06");
  const drag = async (id: string, above: string) => {
    const to = await middle(row(page, above));
    await dragTo(page, await middle(row(page, id).locator("b")), { x: to.x, y: to.top + 4 });
  };
  await drag("dentist", "post");
  await drag("climb1", "readme");
  const want = [["Book dentist", "Write launch post", "Read chapter 4", "Return parcel"], ["Buy stamps", "Climbing session", "Finish project README", "Email tutor"]];
  expect([await list(page, "unscheduled"), await list(page, "day")]).toEqual(want);
  // From the keyboard as well.
  await row(page, "parcel").getByRole("link").focus();
  await page.keyboard.press("Alt+ArrowUp");
  want[0] = ["Book dentist", "Write launch post", "Return parcel", "Read chapter 4"];
  await expect.poll(() => list(page, "unscheduled")).toEqual(want[0]);
  page = await restart(page, "#/day/2027-01-06");
  expect([await list(page, "unscheduled"), await list(page, "day")]).toEqual(want);
});

test("T6 Filter", async ({ context }) => {
  const mk = (id: string, goal: string | null, energy: Item["energy"], mins: number): Partial<Item> => ({ id, title: id, goal, energy, mins });
  const page = await sample(context, "#/week/2027-01-06", undefined, [mk("a", "app", "low", 15), mk("b", "app", "high", 60), mk("c", "stats", "low", 30), mk("d", "stats", null, 90), mk("e", null, "low", 15), mk("f", null, "medium", 45), mk("g", "climb", "high", 61), { ...mk("h", "app", "low", 15), date: "2027-01-07", start: 600 }]);
  const menu = page.getByRole("dialog", { name: "Filter" });
  const pick = async (...names: string[]) => {
    if (!(await menu.isVisible())) await page.getByRole("button", { name: /^Filter/ }).click();
    const all = menu.getByRole("button", { name: "Show Everything" });
    if (await all.isVisible()) await all.click();
    for (const n of names) await menu.getByLabel(n, { exact: true }).check();
    return [...(await list(page, "unscheduled")), ...(await page.locator("[data-block]").evaluateAll((b) => b.map((x) => (x as HTMLElement).dataset.block!)))].join("");
  };
  const cases: [string[], string][] = [
    [[], "abcdefgh"], [["Launch portfolio app"], "abh"], [["No goal"], "ef"], [["Low"], "aceh"], [["High"], "bg"], [["Up to 15 min"], "aeh"], [["16 to 30 min"], "c"], [["31 to 60 min"], "bf"], [["Over 1 hr"], "dg"],
    [["Launch portfolio app", "Pass statistics"], "abcdh"], [["Launch portfolio app", "Low"], "ah"], [["No goal", "Up to 15 min"], "e"], [["Pass statistics", "Low", "16 to 30 min"], "c"], [["Climb a V5", "Low"], ""],
  ];
  for (const [names, want] of cases) expect(await pick(...names), names.join(" + ")).toBe(want);
});

test("T7 Repeat", async ({ context }) => {
  const r = (freq: "day" | "week" | "month" | "year", every: number, day?: number) => ({ freq, every, ...(day ? { day } : {}) });
  const cases: [string, Item["repeat"], string[]][] = [
    ["2027-01-06", r("day", 1), ["2027-01-07", "2027-01-08"]],
    ["2027-01-29", r("week", 1), ["2027-02-05", "2027-02-12"]],
    ["2027-01-20", r("week", 2), ["2027-02-03", "2027-02-17"]],
    ["2027-01-31", r("month", 1, 31), ["2027-02-28", "2027-03-31", "2027-04-30"]],
    ["2027-12-30", r("month", 1, 30), ["2028-01-30", "2028-02-29", "2028-03-30"]],
    ["2028-02-29", r("year", 1, 29), ["2029-02-28"]],
  ];
  const page = await sample(context, "", undefined, cases.map(([date, repeat], k) => ({ id: `r${k}`, title: `Repeat ${k}`, date, start: 540, repeat, subtasks: [{ id: "s", title: "step", done: true }] })));
  for (const [k, [, , wants]] of cases.entries()) {
    let id = `r${k}`;
    for (const want of wants) {
      const n = (await items(page)).length;
      await goTo(page, `#/item/${id}`);
      await page.getByRole("button", { name: "Mark Done" }).click();
      const all = await items(page);
      expect(all, "one copy only").toHaveLength(n + 1);
      const made = all.find((i) => i.id === all.find((x) => x.id === id)!.next)!;
      expect(made).toMatchObject({ date: want, start: 540, done: false, title: `Repeat ${k}` });
      expect(made.subtasks[0].done).toBe(false);
      id = made.id;
    }
  }
  // Unticking takes the unused copy back, and ticking again makes just one.
  const n = (await items(page)).length;
  await goTo(page, "#/item/r5");
  await page.getByRole("button", { name: "Mark Not Done" }).click();
  expect(await items(page)).toHaveLength(n - 1);
  await page.getByRole("button", { name: "Mark Done" }).click();
  expect(await items(page)).toHaveLength(n);
});

test("T8 Subtasks", async ({ context }) => {
  const page = await sample(context, "#/item/tutor");
  for (const [k, s] of ["One", "Two", "Three", "Four", "Five"].entries()) {
    k ? await page.keyboard.press("Enter") : await page.getByRole("button", { name: "Add Subtask" }).click();
    await page.getByRole("textbox", { name: "Subtask" }).nth(k).fill(s);
  }
  await page.getByRole("checkbox", { name: "Complete One" }).check();
  await page.getByRole("checkbox", { name: "Complete Four" }).check();
  expect((await item(page, "tutor")).subtasks.map((s) => [s.title, s.done])).toEqual([["One", true], ["Two", false], ["Three", false], ["Four", true], ["Five", false]]);
  await goTo(page, "#/day/2027-01-06");
  await expect(row(page, "tutor").getByText("2/5")).toBeVisible();
  await goTo(page, "#/week/2027-01-06");
  await expect(page.locator('[data-block="readme"]').getByText("2/5")).toBeVisible();
});

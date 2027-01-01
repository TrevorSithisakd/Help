import type { Page } from "@playwright/test";
import { expect, GOALS, ITEMS, sample, test } from "./helpers";

/** "Now" is Wednesday 6 January 2027, in the week of Monday the 4th. */
const goal = (id: string, more = {}) => ({ id, name: id, due: "2027-06-30", ...more });
const said = async (page: Page, name: string) => (await page.getByRole("region", { name: "Goals", exact: true }).getByRole("link", { name }).locator(".signal").allInnerTexts()).join();
const late = { milestones: [{ id: "m", title: "First draft", week: "2026-12-28", done: false }] };

test("Q1 A goal says when nothing is planned, when it is behind, and when time is short", async ({ context }) => {
  const task = (goal: string, date: string | null, more = {}) => ({ id: `t-${goal}`, title: "Work", goal, date, ...more });
  const cases: [object, object[], string][] = [
    [{}, [task("g", "2027-01-08")], ""],
    [{}, [task("g", "2027-01-04", { done: true })], ""],
    [{}, [task("g", "2027-01-08", { kind: "event" })], ""],
    [{}, [task("g", "2026-12-07", { kind: "event", repeat: { freq: "week", every: 1 } })], ""],
    // Friday's copy isn't made until Friday, but it is planned.
    [{}, [task("g", "2027-01-01", { done: true, repeat: { freq: "week", every: 1 } })], ""],
    [{}, [task("g", "2027-01-01", { done: true, repeat: { freq: "month", every: 1 } })], "Nothing planned, 25 weeks left"],
    [{}, [], "Nothing planned, 25 weeks left"],
    [{}, [task("g", null)], "Nothing planned, 25 weeks left"],
    [{}, [task("g", "2027-01-11")], "Nothing planned, 25 weeks left"],
    [{}, [task("g", "2027-01-08", { deleted: true })], "Nothing planned, 25 weeks left"],
    [{ due: null }, [], "Nothing planned"],
    [late, [task("g", "2027-01-08")], "Behind, 25 weeks left"],
    [late, [], "Behind, 25 weeks left"],
    [{ milestones: [{ ...late.milestones[0], done: true }, { id: "n", title: "Next", week: "2027-01-04", done: false }, { id: "o", title: "Some day", week: null, done: false }] }, [task("g", "2027-01-08")], ""],
    [{ due: "2027-02-05" }, [task("g", "2027-01-08")], "4 weeks left"],
    [{ due: "2027-02-06" }, [task("g", "2027-01-08")], ""],
    [{ due: "2027-01-07" }, [task("g", "2027-01-08")], "1 day left"],
    [{ due: "2027-01-06" }, [task("g", "2027-01-08")], "Due today"],
    [{ due: "2027-01-01" }, [task("g", "2027-01-08")], "Date has passed"],
  ];
  const page = await sample(context, "", [], []);
  for (const [g, list, want] of cases) {
    await page.evaluate(([g, list]) => window.help.seed([{ milestones: [], ...(g as object) }], [{ id: "t-g", title: "", date: null, goal: null }, ...(list as object[])]), [goal("g", g), list] as const);
    await expect.poll(() => said(page, "g"), { message: JSON.stringify([g, list]) }).toBe(want);
  }
});

test("Q2 It changes as the week is planned, and shows on every goal page", async ({ browser }) => {
  const goals = [{ ...GOALS[0], milestones: [...GOALS[0].milestones!, { id: "old", title: "Ask for advice", week: "2026-12-28", done: false }] }, GOALS[1], { ...GOALS[2], due: "2027-01-20" }];
  const items = ITEMS.filter((i) => i.goal !== "climb");
  const pc = await sample(await browser.newContext({ timezoneId: "Australia/Sydney", locale: "en-AU" }), "#/week", goals, items);
  expect([await said(pc, "Launch portfolio app"), await said(pc, "Pass statistics"), await said(pc, "Climb a V5")]).toEqual(["Behind, 12 weeks left", "", "Nothing planned, 2 weeks left"]);
  await pc.screenshot({ path: "test-results/signals-pc.png" });
  await pc.evaluate(() => window.help.seed([], [{ id: "c", title: "Climb", goal: "climb", date: "2027-01-09" }]));
  await expect.poll(() => said(pc, "Climb a V5")).toBe("2 weeks left");
  await pc.evaluate(() => void (location.hash = "#/goal/app"));
  await expect(pc.getByText("Late, week of 28 Dec")).toBeVisible();
  await pc.screenshot({ path: "test-results/signals-goal.png" });
  await pc.getByRole("checkbox", { name: "Complete Ask for advice" }).check();
  await expect.poll(() => said(pc, "Launch portfolio app")).toBe("");
  await expect(pc.getByText("Late, week of")).toHaveCount(0);
  await pc.evaluate(() => void (location.hash = "#/goals"));
  await pc.screenshot({ path: "test-results/signals-all.png" });

  const phone = await sample(await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, colorScheme: "dark", userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 9) Chrome/140.0.0.0 Mobile", timezoneId: "Australia/Sydney", locale: "en-AU" }), "#/today", goals, items);
  await expect(phone.getByRole("region", { name: "Goals" }).locator(".signal")).toHaveText(["Behind", "Nothing planned"]);
  await phone.screenshot({ path: "test-results/signals-phone.png" });
});

import type { Page } from "@playwright/test";
import { block, dragTo, expect, goTo, item, middle, row, sample, spot, test } from "./helpers";

const side = (page: Page, name: string) => page.locator(".sidebar .goal-link", { hasText: name });

test("G1 Always in view", async ({ context }) => {
  const page = await sample(context);
  for (const h of ["#/week/2027-01-06", "#/day/2027-01-06", "#/month/2027-01-06", "#/item/readme", "#/item/due", "#/goal/stats", "#/goals"]) {
    await goTo(page, h);
    for (const [name, n] of [["Launch portfolio app", "1 of 3"], ["Pass statistics", "2 of 4"], ["Climb a V5", "1 of 3"]]) {
      await expect(side(page, name)).toBeInViewport({ ratio: 1 });
      await expect(side(page, name)).toContainText(n);
      await expect(side(page, name).getByRole("img")).toHaveAttribute("aria-label", `${n} tasks done this week`);
    }
  }
  // A fourth goal waits instead of crowding the sidebar.
  await page.getByRole("button", { name: "Add Goal" }).click();
  await page.getByLabel("Goal name").fill("Learn Spanish");
  await expect(page.getByLabel("Status")).toHaveValue("later");
  await expect(page.locator(".sidebar a.goal-link[href^='#/goal/']")).toHaveCount(3);
  await expect(page.getByText(/already have 3 active goals/)).toBeVisible();
});

test("G2 Card links to its goal", async ({ context }) => {
  const page = await sample(context, "#/item/readme");
  const box = page.getByRole("region", { name: "Goal", exact: true });
  await expect(box).toContainText("Launch portfolio app");
  await expect(box).toContainText("README finished");
  await expect(box).toContainText("1 of 3 done");
  await box.getByRole("link").click();
  await expect(page).toHaveURL(/#\/goal\/app$/);
  await expect(page.getByLabel("Goal name")).toHaveValue("Launch portfolio app");
});

test("G3 Progress is right", async ({ context }) => {
  const page = await sample(context, "#/week/2027-01-06");
  const NAMES: Record<string, string> = { app: "Launch portfolio app", stats: "Pass statistics", climb: "Climb a V5" };
  const card: Record<string, string> = { app: "bug", stats: "ex", climb: "climb1" };
  const check = async (g: string, want: string, why: string) => {
    await expect(side(page, NAMES[g]), why).toContainText(want);
    const here = await page.evaluate(() => location.hash);
    await goTo(page, `#/goal/${g}`);
    await expect(page.getByRole("region", { name: "Progress" }), why).toContainText(`${want} done`);
    await goTo(page, `#/item/${card[g]}`);
    await expect(page.getByRole("region", { name: "Goal", exact: true }), why).toContainText(`${want} done`);
    await goTo(page, here);
  };
  await block(page, "readme").getByRole("checkbox").check();
  await check("app", "2 of 3", "1 finish");
  await block(page, "readme").getByRole("checkbox").uncheck();
  await check("app", "1 of 3", "2 unfinish");
  await dragTo(page, await middle(row(page, "post")), await spot(page, "2027-01-08", 1140));
  await check("app", "1 of 4", "3 schedule into this week");
  await goTo(page, "#/item/post");
  await page.getByLabel("Date", { exact: true }).fill("2027-01-13");
  await check("app", "1 of 3", "4 move to next week");
  await page.getByLabel("Date", { exact: true }).fill("2027-01-10");
  await check("app", "1 of 4", "5 move back to Sunday");
  await page.getByRole("button", { name: "Delete Task" }).click();
  await check("app", "1 of 3", "6 delete");
  await page.keyboard.press("Control+z");
  await check("app", "1 of 4", "7 undo delete");
  await goTo(page, "#/item/post");
  await page.getByRole("button", { name: "Change Goal" }).click();
  await page.getByRole("button", { name: "Climb a V5" }).click();
  await check("app", "1 of 3", "8 change goal, old one");
  await check("climb", "1 of 4", "8 change goal, new one");
  await goTo(page, "#/item/tutor");
  await page.getByRole("button", { name: "Clear date" }).click();
  await check("stats", "2 of 3", "9 back to Unscheduled");
  await goTo(page, "#/day/2027-01-06");
  await page.getByRole("textbox", { name: "Add a task" }).fill("Flash cards today #stats");
  await page.keyboard.press("Enter");
  await check("stats", "2 of 4", "10 add");
});

test("G4 No goal is clear", async ({ context }) => {
  const page = await sample(context, "#/week/2027-01-06");
  await expect(row(page, "parcel")).toContainText("No goal");
  await expect(block(page, "team")).toHaveClass(/g-none/);
  // Grey means no channel stands out.
  const grey = await block(page, "team").evaluate((e) => getComputedStyle(e).backgroundColor.match(/[\d.]+/g)!.slice(0, 3).map(Number));
  expect(Math.max(...grey) - Math.min(...grey)).toBeLessThanOrEqual(8);
  await row(page, "parcel").getByRole("link").click();
  const box = page.getByRole("region", { name: "Goal", exact: true });
  await expect(box).toContainText("No goal");
  await expect(box).toHaveClass(/g-none/);
  await box.getByRole("button", { name: "Choose Goal" }).click();
  await page.getByRole("button", { name: "Pass statistics" }).click();
  await expect(box).toContainText("Pass statistics");
  expect((await item(page, "parcel")).goal).toBe("stats");
  await expect(row(page, "parcel")).toContainText("Pass statistics");
});

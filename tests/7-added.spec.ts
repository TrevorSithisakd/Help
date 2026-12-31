import type { Page } from "@playwright/test";
import { block, expect, goTo, items, sample, spot, test } from "./helpers";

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
  await page.evaluate(() => window.help.setUi({ update: "9.9.9" }));
  await update.click();
  await expect(page.getByRole("dialog")).toContainText("Update to version 9.9.9?");
  await page.screenshot({ path: "test-results/update.png" });
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(update).toBeVisible();
  await goTo(page, "#/item/work");
  await expect(update).toBeVisible();
});

import { sample, test, goTo } from "./helpers";
test("screens", async ({ context }) => {
  const page = await sample(context);
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const [n, h] of [["week", "#/week/2027-01-06"], ["day", "#/day/2027-01-06"], ["month", "#/month/2027-01-06"], ["card", "#/item/readme"], ["goal", "#/goal/app"]]) {
      await goTo(page, h);
      await page.waitForTimeout(150);
      await page.screenshot({ path: `test-results/screens/${n}-${scheme}.png` });
    }
  }
  await goTo(page, "#/week/2027-01-06"); console.log((page as any).errors, await page.locator("[data-hours]").evaluate((e) => [e.scrollTop, e.scrollHeight, e.clientHeight]));
});

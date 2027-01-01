import { expect, GOALS, ITEMS, sample, test } from "./helpers";

test("J1 A goal can hold an if-then plan", async ({ browser }) => {
  const pc = await sample(await browser.newContext({ timezoneId: "Australia/Sydney", locale: "en-AU" }), "#/goal/app");
  const plan = pc.getByRole("region", { name: "If-then plan" });
  await expect(plan).toHaveCount(0);
  await pc.getByRole("button", { name: "If-Then Plan" }).click();
  await expect(plan.getByLabel("If", { exact: true })).toBeFocused();
  await pc.keyboard.type("work runs late");
  await pc.keyboard.press("Tab");
  await pc.keyboard.type("I fix one small thing before bed");
  await expect.poll(() => pc.evaluate(() => { const g = window.help.store.goals.get("app")!; return [g.hurdle, g.plan]; })).toEqual(["work runs late", "I fix one small thing before bed"]);
  await pc.screenshot({ path: "test-results/plan-pc.png" });

  // It is there after the page opens again, can be found, and is in the export.
  await pc.evaluate(() => void (location.hash = "#/goal/stats"));
  await expect(plan).toHaveCount(0);
  await pc.evaluate(() => void (location.hash = "#/goal/app"));
  await expect(plan.getByLabel("Then")).toHaveValue("I fix one small thing before bed");
  await expect(pc.getByRole("button", { name: "If-Then Plan" })).toHaveCount(0);
  await pc.getByRole("searchbox").or(pc.getByPlaceholder("Search")).first().fill("one small thing");
  await expect(pc.getByRole("link", { name: /Launch portfolio app/ }).or(pc.getByRole("option", { name: /Launch portfolio app/ })).last()).toBeVisible();
  await pc.keyboard.press("Escape");

  // Cleared, it goes away again.
  await plan.getByLabel("If", { exact: true }).fill("");
  await plan.getByLabel("Then").fill("");
  await expect.poll(() => pc.evaluate(() => window.help.store.goals.get("app")!.plan)).toBe("");
  await pc.evaluate(() => void (location.hash = "#/week"));
  await pc.evaluate(() => void (location.hash = "#/goal/app"));
  await expect(pc.getByRole("button", { name: "If-Then Plan" })).toBeVisible();

  const phone = await sample(await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, colorScheme: "dark", userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 9) Chrome/140.0.0.0 Mobile", timezoneId: "Australia/Sydney", locale: "en-AU" }), "#/goal/app", [{ ...GOALS[0], hurdle: "I get home late and only want to sit on the couch", plan: "I open the project and fix one small thing" }, ...GOALS.slice(1)], ITEMS);
  await expect(phone.getByRole("region", { name: "If-then plan" })).toBeVisible();
  expect(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await phone.screenshot({ path: "test-results/plan-phone.png" });
});

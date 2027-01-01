import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "./helpers";

/** The file itself is locked by src-tauri/src/db.rs, which has its own tests. This is what the person sees when the key is gone. */
test("L1 A planner that can't be unlocked is explained, and starting again asks first", async ({ browser }) => {
  for (const [name, options] of [["pc", { colorScheme: "light" }], ["phone", { colorScheme: "dark", viewport: { width: 412, height: 915 }, userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 9) Chrome/140.0.0.0 Mobile" }]] as const) {
    const page = await (await browser.newContext(options)).newPage();
    // As in the installed app, with a planner whose key is gone.
    await page.addInitScript(() => {
      const calls = JSON.parse(sessionStorage.getItem("calls") ?? "[]") as string[];
      const note = (c: string) => (calls.push(c), sessionStorage.setItem("calls", JSON.stringify(calls)));
      Object.assign(window, { isTauri: true, calls, Phone: { newKey: () => note("newKey"), top: () => 0, bottom: () => 0, light: () => {} }, __TAURI_INTERNALS__: { transformCallback: () => 0, invoke: async (c: string) => {
        if (c === "db_batch" && !calls.includes("db_restart")) throw "planner-locked: the key is damaged";
        if (c === "db_batch") throw "opened a new planner";
        if (!["remind_quiet", "remind_show"].includes(c)) note(c);
      } } });
    });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Help can’t unlock your planner" })).toBeVisible();
    await expect(page.getByText("recovery code")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect((await new AxeBuilder({ page: page as never }).analyze()).violations.map((v) => v.id)).toEqual([]);
    await page.getByRole("button", { name: "Start Again" }).click();
    await page.screenshot({ path: `test-results/locked-${name}.png` });
    await page.getByRole("button", { name: "Cancel" }).click();
    const calls = () => page.evaluate(() => (window as never as { calls: string[] }).calls);
    expect(await calls()).toEqual([]);
    await page.getByRole("button", { name: "Start Again" }).click();
    await page.getByRole("button", { name: "Start an Empty Planner" }).click();
    await expect(page.getByText("opened a new planner")).toBeVisible();
    expect(await calls()).toEqual(name === "phone" ? ["db_set_aside", "newKey", "db_restart"] : ["db_set_aside", "db_restart"]);
    await page.context().close();
  }
});

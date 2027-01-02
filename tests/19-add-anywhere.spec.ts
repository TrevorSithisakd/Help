import { AxeBuilder } from "@axe-core/playwright";
import type { BrowserContext, Page } from "@playwright/test";
import { expect, NOW, sample, test } from "./helpers";

/**
 * Adding from outside the app. Two pages stand in for the two windows on Windows, with the messages between them passed on as the real app does.
 * The shortcut, the icon near the clock and closing are tried for real in tests/notify-on-windows.ps1, and the phone's button in tests/android.mjs.
 */
type Fake = { calls: [string, unknown][]; taken: boolean; mute: boolean; tell(event: string, payload?: unknown): void };
const fake = (page: Page) => page.addInitScript(() => {
  if (sessionStorage.getItem("plain")) return;
  const line = new BroadcastChannel("windows"), heard = new Map<string, number[]>(), back = new Map<number, (v: unknown) => void>();
  let n = 0;
  const label = location.search === "?box" ? "add" : "main";
  const hear = (event: string, payload: unknown) => (heard.get(event) ?? []).forEach((id) => back.get(id)!({ event, id, payload }));
  const w: Fake = { calls: [], taken: false, mute: false, tell: hear };
  line.onmessage = ({ data: [event, payload] }) => w.mute || hear(event, payload);
  Object.assign(window, { isTauri: true, fake: w, __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} }, __TAURI_INTERNALS__: {
    metadata: { currentWindow: { label }, currentWebview: { label, windowLabel: label } },
    transformCallback: (f: (v: unknown) => void) => (back.set(++n, f), n),
    invoke: async (c: string, a: Record<string, unknown> = {}) => {
      if (c === "plugin:event|listen") return heard.set(a.event as string, [...(heard.get(a.event as string) ?? []), a.handler as number]), n;
      if (c === "plugin:event|emit") return void (hear(a.event as string, a.payload), line.postMessage([a.event, a.payload]));
      if (c === "db_select") return [];
      if (c === "remind_opened" || c === "backup_list") return [];
      if (c.startsWith("anywhere") || c === "remind_show") w.calls.push([c, a]);
      if (c === "anywhere_set") return !w.taken;
      if (/^(remind_quiet|relay_ready)$/.test(c)) return false;
      return null;
    },
  } });
});
const f = <T,>(page: Page, run: (w: Fake) => T) => page.evaluate(`(${run})(window.fake)`) as Promise<T>;
async function desktopApp(context: BrowserContext, hash = "") {
  const page = await context.newPage();
  await fake(page);
  await page.clock.setFixedTime(new Date(NOW));
  await page.goto("/" + hash);
  await page.locator(".toolbar").waitFor();
  return page;
}
const all = (page: Page) => page.evaluate(() => [...window.help.store.items.values()]);

test("X1 The small box adds a task through the planner's window", async ({ context }) => {
  const main = await desktopApp(context);
  await main.evaluate(() => window.help.seed([{ id: "climb", name: "Climb outdoors" }, { id: "old", name: "Old one", status: "done" }], []));
  const box = await context.newPage();
  await fake(box);
  await box.setViewportSize({ width: 560, height: 100 });
  await box.clock.setFixedTime(new Date(NOW));
  await box.goto("/?box");
  const field = box.getByRole("textbox", { name: "Add a task" }), status = box.getByRole("status");
  await expect(field).toBeFocused();
  await expect(box.locator(".toolbar")).toHaveCount(0);
  await field.fill("gym tomorrow 6pm #climb");
  await expect(status).toHaveText("Tomorrow, 6 pm, Climb outdoors");
  await box.screenshot({ path: "test-results/add-box.png" });
  expect((await new AxeBuilder({ page: box as never }).analyze()).violations.map((v) => v.id)).toEqual([]);
  await field.press("Enter");
  await expect(status).toHaveText("Added to Tomorrow");
  await expect(field).toHaveValue("");
  await expect.poll(() => f(box, (w) => w.calls.some(([c]) => c === "anywhere_hide"))).toBe(true);
  expect(await all(main)).toMatchObject([{ title: "gym", kind: "task", date: "2027-01-07", start: 1080, goal: "climb" }]);
  expect(await f(box, (w) => w.calls.some(([c, a]) => c === "anywhere_fit" && (a as { height: number }).height > 50))).toBe(true);

  // No answer: the words stay, and trying again adds them once.
  await f(box, (w) => void ((w.mute = true), (w.calls.length = 0)));
  await field.fill("Buy chalk");
  await field.press("Enter");
  await expect(status).toHaveText("Help didn’t answer. Press Enter to try again.", { timeout: 8000 });
  await expect(field).toHaveValue("Buy chalk");
  await f(box, (w) => void (w.mute = false));
  await field.press("Enter");
  await expect(status).toHaveText("Added");
  expect((await all(main)).filter((i) => i.title === "Buy chalk")).toMatchObject([{ date: null }]);

  // Writing the next one at once keeps the box open.
  await f(box, (w) => void (w.calls.length = 0));
  await field.fill("Next one");
  await box.waitForTimeout(1300);
  expect(await f(box, (w) => w.calls.map(([c]) => c).filter((c) => c === "anywhere_hide"))).toEqual([]);
  await field.press("Escape");
  await expect(field).toHaveValue("");
  expect(await f(box, (w) => w.calls.some(([c]) => c === "anywhere_hide"))).toBe(true);

  // The box follows the theme and text size from Settings.
  await main.evaluate(() => window.help.store.save([{ tbl: "settings", id: "me", set: { theme: "dark", textSize: "larger" } }]));
  await f(box, (w) => w.tell("add-open"));
  await expect.poll(() => box.evaluate(() => [document.documentElement.dataset.theme, document.documentElement.dataset.size])).toEqual(["dark", "larger"]);
  await field.fill("gym tomorrow 6pm #climb");
  expect(await box.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await box.screenshot({ path: "test-results/add-box-dark.png" });
});

test("X2 The shortcut is chosen in Settings, and closing the window only hides it", async ({ context }) => {
  const page = await desktopApp(context, "#/settings");
  const last = () => f(page, (w) => w.calls.filter(([c]) => c === "anywhere_set").at(-1)?.[1]);
  const close = () => f(page, (w) => w.tell("tauri://close-requested"));
  const section = page.getByRole("region", { name: "Add from anywhere" });
  await expect.poll(last).toEqual({ on: true, keys: "Ctrl+Alt+KeyA", startup: false });
  await section.scrollIntoViewIfNeeded();
  await section.screenshot({ path: "test-results/anywhere-settings.png" });
  await section.getByRole("button", { name: "Change shortcut, now Ctrl + Alt + A" }).click();
  // The old keys are free meanwhile.
  await expect.poll(last).toMatchObject({ keys: "" });
  await page.keyboard.press("Control+c");
  await expect(section.getByRole("status")).toContainText("Use at least two of");
  await f(page, (w) => void (w.taken = true));
  await page.keyboard.press("Control+Shift+Space");
  await expect.poll(last).toMatchObject({ keys: "Ctrl+Shift+Space" });
  await expect(section.getByRole("status")).toHaveText("Another program already uses these keys, so choose others.");
  expect((await new AxeBuilder({ page: page as never }).analyze()).violations.map((v) => v.id)).toEqual([]);
  await section.getByRole("button", { name: "Change shortcut, now Ctrl + Shift + Space" }).click();
  await page.keyboard.press("Escape");
  await expect.poll(last).toMatchObject({ keys: "Ctrl+Shift+Space" });
  await section.getByRole("group", { name: "Start with Windows" }).getByRole("button", { name: "On" }).click();
  await expect.poll(last).toMatchObject({ startup: true });

  // The first time, a notification says where Help went. Next time it opens on this week.
  await close();
  await expect.poll(() => f(page, (w) => w.calls.at(-1))).toEqual(["anywhere_tuck", { tell: true }]);
  await expect(page.locator("main.cal")).toBeVisible();
  // Quit, from the icon.
  await f(page, (w) => w.tell("quit"));
  await expect.poll(() => f(page, (w) => w.calls.at(-1)?.[0])).toBe("anywhere_quit");
  await page.evaluate(() => void (location.hash = "#/settings"));
  await section.getByRole("group", { name: "Add a task from any program" }).getByRole("button", { name: "Off" }).click();
  await expect.poll(last).toMatchObject({ on: false });
  await expect(section.getByRole("button", { name: /shortcut/ })).toHaveCount(0);
  // None of it reaches another device.
  expect(await page.evaluate(async () => (await window.help.store.changesFor("x", 0)).changes.filter((c) => ["anywhere", "keys", "startup"].includes(c.field)))).toEqual([]);
});

test("X3 On the phone, a shared link becomes a task, and the app before comes back", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 9) Chrome/140.0.0.0 Mobile Safari/537.36", timezoneId: "Australia/Sydney", locale: "en-AU" });
  const page = await sample(context, "#/today");
  type Phone = { give: object | null; left: string[]; tile?: boolean };
  await page.evaluate(() => {
    const w = window as never as Phone & Record<string, unknown>;
    w.left = [];
    w.Phone = { top: () => 0, bottom: () => 0, light: () => {}, canTile: () => true, hasTile: () => !!w.tile, addTile: () => void w.left.push("tile"), leave: (s: string) => w.left.push(s), shared: () => (w.give ? JSON.stringify(w.give) : "") };
    return window.help.startReminders({ set: () => {}, allowed: () => true, ask: () => {}, opened: (go) => void (w.press = go) });
  });
  const open = (give: object | null) => page.evaluate((g) => { const w = window as never as Phone & { press(h: string): void }; w.give = g; w.press("#/add"); }, give);
  const left = () => page.evaluate(() => (window as never as Phone).left);
  const sheet = page.getByRole("dialog", { name: "Add" }), added = async () => (await all(page)).at(-1);
  await open({ outside: true, subject: "How Sydney looks today", text: "https://example.com/a?b=1" });
  // A shared title stays as it is, even with a day in it.
  await expect(sheet.getByLabel("Add a task")).toHaveValue("How Sydney looks today");
  await expect(sheet).toContainText("Keeps the link to example.com");
  await page.screenshot({ path: "test-results/shared.png" });
  expect((await new AxeBuilder({ page: page as never }).analyze()).violations.map((v) => v.id)).toEqual([]);
  await sheet.getByRole("button", { name: "Add", exact: true }).tap();
  await expect.poll(left).toEqual(["Added to Unscheduled"]);
  expect(await added()).toMatchObject({ title: "How Sydney looks today", date: null, links: [{ url: "https://example.com/a?b=1", title: "example.com" }] });
  // The button in Quick Settings brings nothing, and words are read as usual.
  await open({ outside: true });
  await sheet.getByLabel("Add a task").fill("gym tomorrow 6pm");
  await sheet.getByRole("button", { name: "Add", exact: true }).tap();
  await expect.poll(left).toEqual(["Added to Unscheduled", "Added to Tomorrow"]);
  expect(await added()).toMatchObject({ title: "gym", date: "2027-01-07", links: [] });
  await open({ outside: true, text: "Worth reading: https://example.com/x." });
  await expect(sheet.getByLabel("Add a task")).toHaveValue("Worth reading");
  await sheet.getByRole("button", { name: "Cancel" }).tap();
  await expect.poll(left).toEqual(["Added to Unscheduled", "Added to Tomorrow", ""]);
  // Adding inside the app is as before.
  await page.getByRole("button", { name: "Add", exact: true }).tap();
  await expect(sheet.getByLabel("Add a task")).toHaveValue("");
  await sheet.getByLabel("Add a task").fill("Inside");
  await sheet.getByRole("button", { name: "Add", exact: true }).tap();
  await expect(page.getByRole("region", { name: "Message" })).toContainText("Added to Unscheduled");
  expect(await left()).toHaveLength(3);
  await page.evaluate(() => void (location.hash = "#/settings"));
  await page.getByRole("button", { name: "Add the Button" }).tap();
  expect((await left()).at(-1)).toBe("tile");
  // Settings says so once Android has added it, and again when it was taken away.
  const row = page.getByRole("region", { name: "Add from anywhere" });
  const heard = (there: boolean) => page.evaluate((t) => { (window as never as { tile: boolean }).tile = t; dispatchEvent(new Event("phone-tile")); }, there);
  await expect(row.getByText("Added", { exact: true })).toHaveCount(0);
  await heard(true);
  await expect(row.getByText("Added", { exact: true })).toBeVisible();
  await expect(row.getByRole("status")).toContainText("last page");
  await row.scrollIntoViewIfNeeded();
  await row.screenshot({ path: "test-results/tile.png" });
  expect((await new AxeBuilder({ page: page as never }).analyze()).violations.map((v) => v.id)).toEqual([]);
  await page.evaluate(() => void dispatchEvent(new Event("phone-tile-already")));
  await expect(page.getByRole("region", { name: "Message" })).toContainText("already there");
  await heard(false);
  await expect(row.getByRole("button", { name: "Add the Button" })).toBeVisible();
});

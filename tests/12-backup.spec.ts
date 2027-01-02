import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, item, items, records, sample, test } from "./helpers";

type Fake = { files: Record<string, string>; second: Record<string, string>; full: boolean; picked: string | null; out: [string, string][] };
/** Keeps backups in the page instead of on the disk. */
const shelve = (page: Page, files: Record<string, string> = {}) => page.evaluate((files) => {
  const f: Fake = { files, second: {}, full: false, picked: "D:\\Backups", out: [] };
  Object.assign(window, { shelf: f });
  window.help.startBackups({
    save: async (n, t, also) => { if (f.full) throw new Error("full"); f.files[n] = t; if (also) f.second[n] = t; return { also: true }; },
    list: async () => Object.keys(f.files), read: async (n) => f.files[n], folder: async () => f.picked,
    forget: async (all) => all.forEach((n) => { delete f.files[n]; delete f.second[n]; }), file: async (n, t) => (f.out.push([n, t]), true),
  });
}, files);
const shelf = (page: Page) => page.evaluate(() => (window as never as { shelf: Fake }).shelf);
/** Settings reads the list when it opens, so it opens after the shelf is there. */
const settings = async (page: Page) => { await page.evaluate(() => void (location.hash = "#/settings/backup")); return page.getByRole("region", { name: "Backup" }); };
const all = async (page: Page) => { const { items, goals, settings, answers } = await records(page); return { items, goals, settings, answers }; };

test("B1 A backup is made each day, and restoring brings everything back", async ({ context }) => {
  const page = await sample(context);
  await shelve(page);
  await expect.poll(async () => Object.keys((await shelf(page)).files)).toEqual(["planner-2027-01-06"]);
  const before = await all(page), n = (await items(page)).length;
  await page.evaluate(() => {
    window.help.store.save([{ tbl: "items", id: "readme", set: { title: "Ruined", notes: "" } }, { tbl: "items", id: "tutor", set: { deleted: true } }, { tbl: "goals", id: "climb", set: { name: "Ruined" } }]);
    return window.help.seed([], [{ id: "new", title: "Made since" }]);
  });
  const ruined = await all(page);
  const part = await settings(page);
  await part.getByRole("button", { name: "Show Backups" }).click();
  await page.screenshot({ path: "test-results/backup-pc.png" });
  await part.getByRole("button", { name: "Restore Today", exact: true }).click();
  const ask = page.getByRole("dialog");
  await expect(ask).toContainText(`${n} tasks and events and 3 goals`);
  await page.screenshot({ path: "test-results/backup-ask.png" });
  await ask.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByText("Your planner is restored").first()).toBeVisible();
  const now = await all(page);
  expect(now.goals).toEqual(before.goals);
  expect(now.items.filter((i) => i.id !== "new")).toEqual(before.items);
  expect((await item(page, "new")).deleted).toBe(true);
  // What was there just before is kept as well, and one Undo goes back to it.
  await expect(part.getByText("Before a restore")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await item(page, "readme")).title).toBe("Ruined");
  const back = await all(page);
  expect(back.items).toEqual(ruined.items);
  expect(back.goals).toEqual(ruined.goals);
  // The log alone still rebuilds the planner, so a restore syncs like any change.
  expect(await page.evaluate(() => window.help.replayed())).toEqual(back);
});

test("B2 A backup fills an empty planner, and a bad file changes nothing", async ({ browser }) => {
  const one = await browser.newContext({ timezoneId: "Australia/Sydney", locale: "en-AU" }), two = await browser.newContext({ timezoneId: "Australia/Sydney", locale: "en-AU" });
  const page = await sample(one), text = await page.evaluate(() => window.help.backupText()), before = await all(page);
  const fresh = await sample(two, "", [], []);
  await shelve(fresh);
  expect(Object.keys((await shelf(fresh)).files)).toEqual([]);
  const part = await settings(fresh), file = part.getByLabel("Backup file");
  const give = (t: string) => file.setInputFiles({ name: "mine.json", mimeType: "application/json", buffer: Buffer.from(t) });
  const made = JSON.parse(text);
  const wrong = (change: (b: typeof made) => void) => { const b = JSON.parse(text); change(b); return JSON.stringify(b); };
  for (const bad of ["", "{}", "hello", text.slice(0, 900), wrong((b) => (b.items[0].title = 5)), wrong((b) => (b.items[0].skip = "x")), wrong((b) => delete b.goals), wrong((b) => (b.items[0].links = [{ id: "a", title: "x", url: "javascript:alert(1)" }]))]) {
    await fresh.evaluate(() => window.help.setUi({ toast: null }));
    await give(bad);
    await expect(fresh.getByText("isn’t a Help backup").first()).toBeVisible();
  }
  await give(wrong((b) => (b.version = 9)));
  await expect(fresh.getByText("made by a newer version").first()).toBeVisible();
  expect((await records(fresh)).items).toEqual([]);
  // One from a later version with a field this one doesn't know still works.
  await give(wrong((b) => (b.items[0].colourOfSky = "blue")));
  await fresh.getByRole("dialog").getByRole("button", { name: "Restore" }).click();
  await expect.poll(async () => (await records(fresh)).items.length).toBe(before.items.length);
  const now = await all(fresh);
  expect(now.items).toEqual(before.items);
  expect(now.goals).toEqual(before.goals);
  // With no room for a copy of what is here now, nothing is restored.
  await fresh.evaluate(() => { (window as never as { shelf: Fake }).shelf.full = true; window.help.store.save([{ tbl: "items", id: "readme", set: { title: "Keep me" } }]); });
  await give(text);
  await fresh.getByRole("dialog").getByRole("button", { name: "Restore" }).click();
  await expect(fresh.getByText("nothing was changed").first()).toBeVisible();
  expect((await item(fresh, "readme")).title).toBe("Keep me");
  await one.close(); await two.close();
});

test("B3 Old backups go, a second folder gets them too, and export reads well", async ({ context }) => {
  const page = await sample(context);
  const days = Array.from({ length: 60 }, (_, k) => new Date(Date.UTC(2027, 0, 5) - k * 864e5).toISOString().slice(0, 10));
  const gone = await page.evaluate((d) => window.help.tooOld([...d.map((x) => `planner-${x}`), ...Array.from({ length: 12 }, (_, k) => `planner-2027-01-05-10${String(k).padStart(2, "0")}`), "mine"]), days);
  const left = days.filter((d) => !gone.includes(`planner-${d}`));
  expect(left.slice(0, 6)).toEqual(["2027-01-05", "2027-01-04", "2027-01-03", "2027-01-02", "2027-01-01", "2026-12-31"]);
  expect(left.length).toBeGreaterThanOrEqual(10);
  expect(left.length).toBeLessThanOrEqual(11);
  expect(gone).toContain("planner-2027-01-05-1001");
  expect(gone).not.toContain("planner-2027-01-05-1002");
  expect(gone).not.toContain("mine");
  await shelve(page);
  const part = await settings(page);
  await part.getByRole("button", { name: "Choose Folder" }).click();
  await expect(part.getByText("Each backup also goes to D:\\Backups")).toBeVisible();
  expect(Object.keys((await shelf(page)).second)).toEqual(["planner-2027-01-06-1240"]);
  await part.getByRole("button", { name: "Back Up Now" }).click();
  await expect(page.getByText("Backed up").first()).toBeVisible();
  await part.getByRole("button", { name: "Export" }).click();
  await expect.poll(async () => (await shelf(page)).out.length).toBe(1);
  const [name, text] = (await shelf(page)).out[0];
  expect(name).toBe("help-planner-2027-01-06.md");
  expect(text).toContain("- [ ] Email tutor (2027-01-06, 4 pm for 30 min)");
  expect(text).toMatch(/## Goal: .+\n\nState: Active/);
  expect(text).not.toMatch(/<p>|undefined|null|NaN/);
  for (const width of [1280, 412]) {
    await page.setViewportSize({ width, height: 900 });
    expect((await new AxeBuilder({ page: page as never }).include('[aria-label="Backup"]').analyze()).violations.map((v) => v.id)).toEqual([]);
  }
});

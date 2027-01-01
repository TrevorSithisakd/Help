import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createInterface } from "node:readline";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { expect, item, items, NOW, sample, start, test } from "./helpers";
// @ts-expect-error It has no types.
import { INVITE, serve } from "./server.mjs";

/** Several copies of the app, a real copy of the sync server, and the app's own locking in between. */
const WIRE = join(import.meta.dirname, "../src-tauri/target/debug/examples/wire");
const PHONE = { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36" };
// Below the numbers that the system hands out to ordinary connections, so that none of those can be in the way.
let port = 22000 + Number(process.env.TEST_PARALLEL_INDEX ?? 0) * 20;

class World {
  folder = mkdtempSync(join(tmpdir(), "help-server-"));
  port = ++port;
  url = `http://127.0.0.1:${this.port}`;
  server: { stop(): Promise<void> } | null = null;
  contexts: BrowserContext[] = [];
  live: ChildProcess[] = [];
  constructor(private browser: Browser) {}
  async up() { this.server = await serve(this.port, this.folder); }
  async down() { await this.server?.stop(); this.server = null; }
  async end() {
    this.live.forEach((l) => l.kill());
    for (const c of this.contexts) await c.close();
    await this.down();
    rmSync(this.folder, { recursive: true, force: true });
  }
  /** The app's own locking, run as a program. */
  talk(what: string, more: (string | number)[] = [], body = ""): Promise<{ bad?: string; out?: string }> {
    return new Promise((ok) => {
      const c = spawn(WIRE, ["relay", what, this.url, ...more.map(String)]);
      let out = "", bad = "";
      c.stdout.on("data", (d) => (out += d));
      c.stderr.on("data", (d) => (bad += d));
      c.on("close", (n) => ok(n ? { bad: bad.trim() } : { out: out.trim() }));
      c.stdin.on("error", () => {}); // it may finish without reading
      c.stdin.end(body);
    });
  }
  async device(kind: "pc" | "phone", filled = false) {
    const context = await this.browser.newContext({ ...(kind === "phone" ? PHONE : {}), timezoneId: "Australia/Sydney", locale: "en-AU" });
    this.contexts.push(context);
    await context.exposeFunction("talk", (what: string, more: (string | number)[], body?: string) => this.talk(what, more, body));
    await context.exposeBinding("listenTo", ({ page }, code: string | null) => {
      const old = (page as never as { heard?: ChildProcess }).heard;
      old?.kill();
      if (!code) return;
      const c = spawn(WIRE, ["relay", "live", this.url, code]);
      Object.assign(page, { heard: c });
      this.live.push(c);
      page.on("close", () => c.kill());
      createInterface({ input: c.stdout! }).on("line", (l) => void page.evaluate((n) => (window as never as { news(n: number | null): void }).news(n), l === "down" ? null : Number(l)).catch(() => {}));
    });
    const page = filled ? await sample(context, "#/settings") : await start(context, "#/settings");
    await connect(page);
    return page;
  }
}
/** Gives the page a way to the server, and remembers the copies it asked for. */
const connect = (page: Page) => page.evaluate(async () => {
  const w = window as never as { talk(what: string, more: unknown[], body?: string): Promise<{ bad?: string; out?: string }>; listenTo(c: string | null): Promise<void>; news: unknown; copies: string[] };
  w.copies = [];
  const go = async (what: string, more: unknown[], body?: string) => { const r = await w.talk(what, more, body); if (r.bad !== undefined) throw r.bad; return r.out!; };
  await window.help.startRelay({
    ready: async () => true, code: (c) => go("code", c === undefined ? [] : [c]), make: async (c, i) => void (await go("make", [c, i])),
    pull: async (c, n) => JSON.parse(await go("pull", [c, n])), push: async (c, b, n) => Number(await go("push", n === undefined ? [c] : [c, n], b)),
    erase: async (c) => void (await go("erase", [c])), live: (c) => w.listenTo(c), on: async (news) => void (w.news = news), copy: async (n) => void w.copies.push(n),
  });
});
const edit = (page: Page, id: string, set: object, tbl = "items") => page.evaluate(([id, set, tbl]) => window.help.store.save([{ tbl, id, set } as never]), [id, set, tbl] as const);
const sync = (page: Page) => page.evaluate(() => window.help.syncAnywhere());
const all = (page: Page) => page.evaluate(async () => {
  const d = await window.help.dump();
  return { items: d.items, goals: d.goals, me: d.settings.map(({ theme: _, textSize: __, notify: ___, ...s }) => s) };
});
const same = async (a: Page, b: Page) => expect(await all(b)).toEqual(await all(a));
const on = (page: Page) => page.getByText("Changes go across on any network.");
async function turnOn(page: Page) {
  await page.getByRole("button", { name: "Turn On" }).click();
  await page.getByLabel("Invite code").fill(INVITE);
  await page.getByRole("button", { name: "Turn On" }).click();
  await expect(on(page)).toBeVisible();
  return page.getByLabel("Recovery code", { exact: true }).innerText();
}
async function joinWith(page: Page, code: string) {
  await page.getByRole("button", { name: "Use Recovery Code" }).click();
  await page.getByLabel("Recovery code").fill(code);
  await page.getByRole("button", { name: "Turn On" }).click();
  await expect(on(page)).toBeVisible();
}
const title = async (page: Page, id: string) => (await item(page, id))?.title;
const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [join(d, f)]));

test("R1 The PC and phone meet through the server, which can read nothing", async ({ browser }) => {
  const w = new World(browser);
  await w.up();
  const pc = await w.device("pc", true), phone = await w.device("phone");
  const code = await turnOn(pc);
  expect(code.replace(/ /g, "")).toMatch(/^[0-9A-Z]{32}$/);
  await joinWith(phone, code.toLowerCase());
  await same(pc, phone);
  expect((await items(phone)).length).toBeGreaterThan(30);
  for (const p of [pc, phone]) expect(await p.evaluate(() => (window as never as { copies: string[] }).copies)).toEqual(["before-sync-anywhere"]);
  // Changes arrive by themselves, both ways.
  await edit(pc, "readme", { title: "Zebra from the PC" });
  await expect.poll(() => title(phone, "readme"), { timeout: 8000 }).toBe("Zebra from the PC");
  await edit(phone, "tutor", { title: "Zebra from the phone" });
  await expect.poll(() => title(pc, "tutor"), { timeout: 8000 }).toBe("Zebra from the phone");
  // What came from the server isn't sent back to it.
  await pc.waitForTimeout(1500);
  const held = JSON.parse((await w.talk("pull", [code, 0])).out!);
  expect(held.parcels).toHaveLength(3);
  expect(JSON.stringify(held)).toContain("Zebra from the phone");
  await w.down();
  const kept = Buffer.concat(files(w.folder).map((f) => readFileSync(f))).toString("latin1");
  expect(kept.length).toBeGreaterThan(1000);
  for (const word of ["Zebra", "Email tutor", "stamps", "title", code.replace(/ /g, ""), code.slice(0, 9)]) expect(kept.includes(word), word).toBe(false);
  await w.end();
});

test("R2 Setting it up is clear when something is wrong", async ({ browser }) => {
  const w = new World(browser);
  await w.up();
  const pc = await w.device("pc"), phone = await w.device("phone");
  await pc.getByRole("button", { name: "Turn On" }).click();
  for (const wrong of ["short", "not-a-real-code", "two words é"]) {
    await pc.getByLabel("Invite code").fill(wrong);
    await pc.getByRole("button", { name: "Turn On" }).click();
    await expect(pc.getByRole("alert")).toContainText("invite code didn’t work");
  }
  await pc.getByRole("button", { name: "Cancel" }).click();
  await phone.getByRole("button", { name: "Use Recovery Code" }).tap();
  await phone.getByLabel("Recovery code").fill("ABCD 1234");
  await phone.getByRole("button", { name: "Turn On" }).tap();
  await expect(phone.getByRole("alert")).toContainText("isn’t a whole recovery code");
  await phone.getByLabel("Recovery code").fill((await w.talk("code")).out!);
  await phone.getByRole("button", { name: "Turn On" }).tap();
  await expect(phone.getByRole("alert")).toContainText("Nothing was found");
  const field = (await phone.getByLabel("Recovery code").boundingBox())!;
  expect(field.x).toBeGreaterThanOrEqual(0);
  expect(field.x + field.width).toBeLessThanOrEqual(412);
  await phone.screenshot({ path: "test-results/anywhere-phone.png" });
  await w.down();
  await pc.getByRole("button", { name: "Turn On" }).click();
  await pc.getByLabel("Invite code").fill(INVITE);
  await pc.getByRole("button", { name: "Turn On" }).click();
  await expect(pc.getByRole("alert")).toContainText("couldn’t be reached");
  await w.up();
  await pc.getByRole("button", { name: "Turn On" }).click();
  await expect(on(pc)).toBeVisible();
  await pc.getByLabel("Recovery code", { exact: true }).scrollIntoViewIfNeeded();
  await pc.screenshot({ path: "test-results/anywhere-pc.png" });
  await phone.getByRole("button", { name: "Cancel" }).tap();
  await joinWith(phone, await pc.getByLabel("Recovery code", { exact: true }).innerText());
  await phone.getByRole("button", { name: "Recovery Code" }).tap();
  await phone.getByLabel("Recovery code", { exact: true }).scrollIntoViewIfNeeded();
  await phone.screenshot({ path: "test-results/anywhere-phone-on.png" });
  for (const p of [pc, phone]) {
    expect((await new AxeBuilder({ page: p as never }).analyze()).violations.map((v) => v.id)).toEqual([]);
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await w.end();
});

test("R3 Changes made with no connection are merged, also after restarts", async ({ browser }) => {
  const w = new World(browser);
  await w.up();
  let pc = await w.device("pc", true);
  const phone = await w.device("phone");
  await joinWith(phone, await turnOn(pc));
  await w.down();
  await edit(pc, "tutor", { title: "Email the tutor" });
  await edit(phone, "tutor", { start: 1020 });
  await edit(phone, "readme", { title: "Phone first" });
  await pc.clock.setFixedTime(new Date("2027-01-06T12:41:00+11:00"));
  await edit(pc, "readme", { title: "PC second" });
  await edit(pc, "plants", { deleted: true });
  await edit(phone, "plants", { title: "Water them" });
  await sync(pc);
  await expect(pc.getByText("can’t be reached right now")).toBeVisible();
  // The PC closes before it could send anything, and opens again once the server is back.
  const context = pc.context();
  await pc.evaluate(() => window.help.store.flush());
  await pc.close();
  await w.up();
  pc = await start(context, "#/settings");
  await connect(pc);
  await expect(on(pc)).toBeVisible();
  await sync(pc);
  await sync(phone);
  await sync(pc);
  await same(pc, phone);
  expect(await item(pc, "tutor")).toMatchObject({ title: "Email the tutor", start: 1020 });
  expect(await title(phone, "readme")).toBe("PC second");
  expect((await item(phone, "plants")).deleted).toBe(true);
  // Syncing again changes nothing, here or on the server.
  const size = async () => [(await pc.evaluate(async () => (await window.help.log()).length)), (await phone.evaluate(async () => (await window.help.log()).length))];
  const before = await size();
  await sync(pc); await sync(phone); await sync(pc);
  expect(await size()).toEqual(before);
  await w.end();
});

test("R4 Many changes are tidied into one, and nothing is lost", async ({ browser }) => {
  test.setTimeout(60_000);
  const w = new World(browser);
  await w.up();
  const pc = await w.device("pc", true);
  const code = (await turnOn(pc)).replace(/ /g, "");
  // Another device sends 305 small changes. An app that knows fewer fields than it must leave the tidying alone.
  const parcel = (k: number, fields: number) => JSON.stringify({ v: 1, fields, changes: [{ seq: k, at: `2027-01-07T00:00:00.${String(k).padStart(3, "0")}Z`, device: "other", tbl: "items", row: "tutor", field: "title", value: JSON.stringify(`Change ${k}`) }] });
  const send = async (from: number, to: number, fields: number) => { for (let k = from; k < to; k += 15) await Promise.all(Array.from({ length: Math.min(15, to - k) }, (_, j) => w.talk("push", [code], parcel(k + j, fields)))); };
  await send(1, 305, 999);
  await sync(pc);
  const count = async () => JSON.parse((await w.talk("pull", [code, 999999])).out!).count;
  expect(await count()).toBeGreaterThan(300);
  // The same, once the newest fields are known here too.
  await pc.evaluate(() => window.help.store.setNote("relay:fields", "1"));
  await send(305, 306, 1);
  await sync(pc);
  expect(await count()).toBe(1);
  expect(await title(pc, "tutor")).toBe("Change 305");
  const phone = await w.device("phone");
  await joinWith(phone, code);
  await same(pc, phone);
  await edit(phone, "readme", { title: "After tidying" });
  await expect.poll(() => title(pc, "readme"), { timeout: 8000 }).toBe("After tidying");
  // A parcel that can't be read is passed over. One from a newer kind of app stops syncing until this one is updated.
  await w.talk("push", [code], JSON.stringify({ v: 2, fields: 1, changes: [] }));
  await expect(pc.getByText("Update Help on this device")).toBeVisible({ timeout: 8000 });
  await w.end();
});

test("R5 Turning it off here or everywhere", async ({ browser }) => {
  const w = new World(browser);
  await w.up();
  const pc = await w.device("pc", true), phone = await w.device("phone"), other = await w.device("phone");
  const code = await turnOn(pc);
  // The key goes across with the Wi-Fi link, so a paired phone joins by itself.
  const give = (to: Page) => to.evaluate((c) => window.help.answer(JSON.stringify({ v: 1, device: "pc", since: 0, relay: c })), code.replace(/ /g, ""));
  await give(phone);
  await expect(on(phone)).toBeVisible();
  await same(pc, phone);
  await joinWith(other, code);
  // Turned off on the phone alone, it stays off there even though the PC offers the key again.
  await phone.getByRole("button", { name: "Turn Off", exact: true }).tap();
  await phone.getByRole("button", { name: "Turn Off Here" }).tap();
  await expect(phone.getByRole("button", { name: "Use Recovery Code" })).toBeVisible();
  await give(phone);
  await phone.waitForTimeout(500);
  await expect(on(phone)).toHaveCount(0);
  await edit(pc, "readme", { title: "Only on two" });
  await expect.poll(() => title(other, "readme"), { timeout: 8000 }).toBe("Only on two");
  expect(await title(phone, "readme")).not.toBe("Only on two");
  // Turned off everywhere, the server forgets it and the other device notices.
  const n = (await items(other)).length;
  await pc.getByRole("button", { name: "Turn Off", exact: true }).click();
  await pc.getByRole("button", { name: "Turn Off Everywhere" }).click();
  await expect(pc.getByRole("button", { name: "Use Recovery Code" })).toBeVisible();
  await edit(other, "tutor", { title: "Still mine" });
  await expect(other.getByRole("button", { name: "Use Recovery Code" })).toBeVisible({ timeout: 10_000 });
  expect((await items(other)).length).toBe(n);
  expect((await w.talk("pull", [code, 0])).bad).toBe("no planner");
  // On again, with a new code.
  expect(await turnOn(pc)).not.toBe(code);
  await w.end();
});

test("R6 A server that lost everything is filled again", async ({ browser }) => {
  const w = new World(browser);
  await w.up();
  const pc = await w.device("pc", true), code = await turnOn(pc);
  await pc.evaluate(() => (window as never as { listenTo(c: null): void }).listenTo(null));
  await edit(pc, "readme", { title: "One more" });
  await sync(pc);
  await w.talk("erase", [code]);
  await w.talk("make", [code, INVITE]);
  await sync(pc);
  const phone = await w.device("phone");
  await joinWith(phone, code);
  await same(pc, phone);
  await w.end();
});

test("R7 The closed phone app gets changes, sends its own, and works out the notifications again", async ({ browser }) => {
  const w = new World(browser);
  await w.up();
  const pc = await w.device("pc", true), code = (await turnOn(pc)).replace(/ /g, "");
  const file = join(w.folder, "phone.db"), script = readFileSync(join(import.meta.dirname, "../dist-background/background.js"), "utf8");
  // scripts/Background.kt does this on the phone.
  const rust = (command: string, args: string) => new Promise<[boolean, string]>((done) => {
    const c = spawn(WIRE, ["background", file, w.url, command]);
    let out = "", bad = "";
    c.stdout.on("data", (d) => (out += d));
    c.stderr.on("data", (d) => (bad += d));
    c.on("close", (n) => done(n ? [false, bad.trim()] : [true, out.trim()]));
    c.stdin.on("error", () => {});
    c.stdin.end(args);
  });
  const context = await browser.newContext({ ...PHONE, timezoneId: "Australia/Sydney", locale: "en-AU" });
  w.contexts.push(context);
  await context.exposeFunction("rust", rust);
  // What scripts/Reminders.kt keeps: answers given on notifications, and what was snoozed.
  const kept = { answers: [] as object[], snoozed: [] as object[] };
  await context.exposeFunction("answered", (n: number) => void kept.answers.splice(0, n));
  const look = async () => {
    const page = await context.newPage();
    await page.clock.setFixedTime(new Date(NOW));
    await page.route("**/*", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><body>" }));
    await page.goto("http://localhost:5198/");
    const list = await page.evaluate(([script, kept]) => new Promise<string>((done) => {
      const g = window as never as { Native: unknown; answered(n: number): void; rust(c: string, a: string): Promise<[boolean, string]>; answer(id: number, ok: boolean, body: string): void };
      g.Native = { call: (id: number, c: string, a: string) => void g.rust(c, a).then(([ok, body]) => g.answer(id, ok, body)), done, answers: () => JSON.stringify(kept.answers), answered: (n: number) => g.answered(n), snoozed: () => JSON.stringify(kept.snoozed) };
      (0, eval)(script);
    }), [script, kept] as const);
    await page.close();
    return list;
  };
  const ask = async (sql: string, args: unknown[] = []) => JSON.parse((await rust("db_select", JSON.stringify({ sql, args })))[1]) as Record<string, string>[];
  const put = (sql: string, args: unknown[]) => rust("db_batch", JSON.stringify({ statements: [{ sql, args }] }));
  // Without Sync Anywhere it changes nothing.
  await look();
  expect(await ask("SELECT * FROM items")).toEqual([]);
  await put("INSERT INTO meta (key, value) VALUES ('relay', ?)", [code]);
  await edit(pc, "readme", { title: "Moved on the PC", date: "2027-01-07", start: 600, alerts: [0] });
  await sync(pc);
  const list = JSON.parse(await look()) as { title: string; at: string }[];
  expect(list.some((r) => r.title === "Moved on the PC" && r.at === "2027-01-07T10:00")).toBe(true);
  expect((await ask("SELECT title FROM items WHERE id = 'readme'"))[0].title).toBe("Moved on the PC");
  // A change that never got out of the phone goes now.
  await put("UPDATE items SET title = 'Left on the phone' WHERE id = 'tutor'", []);
  await put("INSERT INTO changes (seq, at, device, tbl, row, field, value) SELECT MAX(seq) + 1, ?, (SELECT value FROM meta WHERE key = 'device'), 'items', 'tutor', 'title', ? FROM changes", [new Date(Date.parse(NOW) + 60_000).toISOString(), '"Left on the phone"']);
  await look();
  await sync(pc);
  expect(await title(pc, "tutor")).toBe("Left on the phone");
  // Done on a notification reaches the PC in the same go, and what was snoozed stays in the list only while it isn't done.
  const back = (ref: string) => ({ id: `${ref}@again`, at: "2027-01-06T12:50:00", until: "2027-01-06T13:50:00", title: `Back: ${ref}`, body: "", go: "#/today", ref, snoozed: true });
  kept.answers.push({ ref: "climb1/2027-01-06", at: NOW }, { ref: "gone/2027-01-06", at: NOW });
  kept.snoozed.push(back("climb1/2027-01-06"), back("tutor/2027-01-06"));
  const after = JSON.parse(await look()) as { title: string; snoozed?: boolean }[];
  expect(after.filter((r) => r.title.startsWith("Back")).map((r) => [r.title, r.snoozed])).toEqual([["Back: tutor/2027-01-06", true]]);
  expect(kept.answers).toEqual([]);
  await sync(pc);
  expect(await pc.evaluate(() => window.help.store.items.get("climb1")!.done)).toBe(true);
  // With no connection the list is still made, from what the phone has.
  await w.down();
  expect(await look()).toContain("Moved on the PC");
  await w.end();
});

import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { join } from "node:path";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { expect, item, items, sample, start, test } from "./helpers";

/** Two copies of the app, a PC and a phone, joined by the real encrypted link from the Rust side. */
const WIRE = join(import.meta.dirname, "../src-tauri/target/debug/examples/wire");
const PHONE = { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36" };
// Below the numbers that the system hands out to ordinary connections, so that none of those can be in the way.
let port = 21000 + Number(process.env.TEST_PARALLEL_INDEX ?? 0) * 20;

type Pair = { pc: Page; phone: Page; host: ChildProcess; pcContext: BrowserContext; phoneContext: BrowserContext; state: { online: boolean } };
async function pairUp(browser: Browser, opts: { empty?: boolean } = {}): Promise<Pair> {
  const at = `127.0.0.1:${++port}`, state = { online: true };
  const pcContext = await browser.newContext({ timezoneId: "Australia/Sydney", locale: "en-AU" });
  const phoneContext = await browser.newContext({ ...PHONE, timezoneId: "Australia/Sydney", locale: "en-AU" });
  const host = spawn(WIRE, ["host", String(port)], { stdio: ["pipe", "pipe", "inherit"] });
  const tell = (l: string) => void host.stdin!.write(l + "\n");
  let gotCode: (c: string) => void = () => {};
  const ready = new Promise<void>((ok) => createInterface({ input: host.stdout! }).on("line", async (l) => {
    const cut = l.indexOf(" "), word = cut < 0 ? l : l.slice(0, cut), rest = l.slice(cut + 1);
    if (word === "ready") ok();
    if (word === "code") gotCode(rest);
    if (word === "paired") await phone.evaluate((k) => (window as never as { paired: (k: string) => void }).paired(k), rest);
    if (word === "ask") tell("answer " + (await phone.evaluate((b) => (window as never as { asked: (b: string) => Promise<string> }).asked(b), rest)));
  }));
  await ready;
  await phoneContext.exposeFunction("tell", (what: string) => (what === "offer" ? new Promise<string>((ok) => ((gotCode = ok), tell("offer"))) : tell(what)));
  await pcContext.exposeFunction("wirePair", (code: string) => {
    if (!state.online) return { bad: "no phone" };
    const r = spawnSync(WIRE, ["pair", at, code], { encoding: "utf8" });
    return r.status ? { bad: r.stderr.trim() } : { key: r.stdout.trim() };
  });
  await pcContext.exposeFunction("wireAsk", (key: string, body: string) => new Promise((ok) => {
    if (!state.online) return ok({ bad: "no phone" });
    const c = spawn(WIRE, ["ask", at, key]);
    let out = "";
    c.stdout.on("data", (d) => (out += d));
    c.on("close", (code) => ok(code ? { bad: "failed" } : { body: out.slice(0, -1) }));
    c.stdin.end(body);
  }));
  const phone = await start(phoneContext);
  const pc = opts.empty ? await start(pcContext) : await sample(pcContext);
  await joinPhone(phone);
  await joinPc(pc);
  return { pc, phone, host, pcContext, phoneContext, state };
}
const joinPhone = (page: Page) => page.evaluate(async () => {
  const w = window as never as { tell: (s: string) => Promise<string>; asked: unknown; paired: unknown };
  await window.help.startLink({
    wait: async (k) => void (await w.tell("keys " + (k[0] ?? ""))), offer: async () => ({ code: await w.tell("offer"), address: "192.168.1.24" }), stopOffer: async () => void (await w.tell("stop")),
    pair: async () => { throw 0; }, ask: async () => { throw 0; }, on: async (asked, paired) => void Object.assign(w, { asked, paired }),
  });
});
const joinPc = (page: Page) => page.evaluate(async () => {
  const w = window as never as { wirePair: (c: string) => Promise<{ key: string; bad?: string }>; wireAsk: (k: string, b: string) => Promise<{ body: string; bad?: string }> };
  const ok = <T extends { bad?: string }>(r: T) => { if (r.bad) throw new Error(r.bad); return r; };
  await window.help.startLink({ wait: async () => {}, offer: async () => { throw 0; }, stopOffer: async () => {}, on: async () => {}, pair: async (c) => ({ address: "here", key: ok(await w.wirePair(c)).key }), ask: async (_, k, b) => ({ address: "here", body: ok(await w.wireAsk(k, b)).body }) });
});
async function connect({ pc, phone }: Pair) {
  await phone.evaluate(() => void (location.hash = "#/settings/sync"));
  await phone.getByRole("button", { name: "Show Code" }).click();
  const code = (await phone.getByLabel("Code", { exact: true }).innerText()).replace(" ", "");
  await pc.evaluate(() => void (location.hash = "#/settings/sync"));
  await pc.getByLabel("Code from your phone").fill(code);
  await pc.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(pc.getByText("Connected to your phone")).toBeVisible();
  await expect(phone.getByText("Connected to your PC")).toBeVisible();
}
const sync = (page: Page) => page.evaluate(() => window.help.syncNow());
const edit = (page: Page, id: string, set: object, tbl = "items") => page.evaluate(([id, set, tbl]) => window.help.store.save([{ tbl, id, set } as never]), [id, set, tbl] as const);
/** Everything that should be the same on both: all but each device's own look. */
const all = (page: Page) => page.evaluate(async () => {
  const d = await window.help.dump();
  return { items: d.items, goals: d.goals, me: d.settings.map(({ theme: _, textSize: __, ...s }) => s) };
});
const same = async ({ pc, phone }: Pair) => expect(await all(phone)).toEqual(await all(pc));
const end = async (p: Pair) => { p.host.kill(); await p.pcContext.close(); await p.phoneContext.close(); };

test("S1 Pairing with a code brings the whole planner across", async ({ browser }) => {
  const p = await pairUp(browser);
  const { pc, phone } = p;
  // A wrong code is refused and says so.
  await phone.evaluate(() => void (location.hash = "#/settings/sync"));
  await phone.getByRole("button", { name: "Show Code" }).click();
  const code = (await phone.getByLabel("Code", { exact: true }).innerText()).replace(" ", "");
  await pc.evaluate(() => void (location.hash = "#/settings/sync"));
  await pc.getByLabel("Code from your phone").fill(code === "111111" ? "222222" : "111111");
  await pc.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(pc.getByRole("alert")).toContainText("didn’t work");
  await pc.screenshot({ path: "test-results/sync-pc.png" });
  await phone.screenshot({ path: "test-results/sync-phone.png" });
  await pc.getByLabel("Code from your phone").fill(code);
  await pc.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(pc.getByText("Connected to your phone")).toBeVisible();
  await expect.poll(async () => (await items(phone)).length).toBeGreaterThan(30);
  await same(p);
  // The phone's log alone rebuilds the phone's planner.
  const [now, rebuilt] = await phone.evaluate(async () => [await window.help.dump(), await window.help.replayed()]);
  expect(rebuilt).toEqual(now);
  await end(p);
});

test("S2 Changes go both ways, and a restart keeps the pairing", async ({ browser }) => {
  const p = await pairUp(browser);
  await connect(p);
  await edit(p.phone, "tutor", { done: true });
  await edit(p.pc, "readme", { title: "From the PC" });
  await sync(p.pc);
  expect((await item(p.pc, "tutor")).done).toBe(true);
  expect((await item(p.phone, "readme")).title).toBe("From the PC");
  // Without being asked, a change arrives within a few seconds.
  await p.phone.evaluate(() => window.help.seed([], [{ id: "auto", title: "Arrives by itself" }]));
  await expect.poll(async () => (await items(p.pc)).some((i) => i.id === "auto"), { timeout: 12_000 }).toBe(true);
  await p.pc.close();
  p.pc = await start(p.pcContext, "#/settings/sync");
  await joinPc(p.pc);
  await expect(p.pc.getByText("Connected to your phone")).toBeVisible();
  await edit(p.phone, "tutor", { done: false });
  await sync(p.pc);
  await same(p);
  await end(p);
});

test("S3 Changes made while apart are merged", async ({ browser }) => {
  const p = await pairUp(browser);
  await connect(p);
  p.state.online = false;
  // Different parts of one task are both kept.
  await edit(p.pc, "tutor", { title: "Email the tutor" });
  await edit(p.phone, "tutor", { start: 1020 });
  // The same part changed on both: the later one counts, whichever side it was on.
  await edit(p.phone, "readme", { title: "Phone first" });
  await p.pc.clock.setFixedTime(new Date("2027-01-06T12:41:00+11:00"));
  await edit(p.pc, "readme", { title: "PC second" });
  await edit(p.pc, "stamps", { title: "PC first" });
  await p.phone.clock.setFixedTime(new Date("2027-01-06T12:45:00+11:00"));
  await edit(p.phone, "stamps", { title: "Phone second" });
  // Deleted on one, renamed on the other: it stays deleted.
  await edit(p.pc, "plants", { deleted: true });
  await edit(p.phone, "plants", { title: "Water them" });
  await p.phone.evaluate(() => window.help.seed([], [{ id: "p1", title: "Made on the phone" }]));
  await p.pc.evaluate(() => window.help.seed([], [{ id: "c1", title: "Made on the PC" }]));
  await sync(p.pc);
  await expect(p.pc.getByText("Waiting for your phone")).toBeVisible();
  p.state.online = true;
  await sync(p.pc);
  expect(await item(p.phone, "tutor")).toMatchObject({ title: "Email the tutor", start: 1020 });
  expect((await item(p.phone, "readme")).title).toBe("PC second");
  expect((await item(p.pc, "stamps")).title).toBe("Phone second");
  expect((await item(p.phone, "plants")).deleted).toBe(true);
  expect((await items(p.pc)).filter((i) => ["p1", "c1"].includes(i.id))).toHaveLength(2);
  await same(p);
  // Syncing again changes nothing.
  const n = await p.pc.evaluate(async () => (await window.help.log()).length);
  await sync(p.pc);
  await sync(p.pc);
  expect(await p.pc.evaluate(async () => (await window.help.log()).length)).toBe(n);
  await end(p);
});

test("S4 A phone with a slow clock can still change what the PC wrote", async ({ browser }) => {
  const p = await pairUp(browser);
  await connect(p);
  await edit(p.pc, "tutor", { title: "PC" });
  await sync(p.pc);
  await p.phone.clock.setFixedTime(new Date("2027-01-06T08:00:00+11:00"));
  await edit(p.phone, "tutor", { title: "Phone, after seeing it" });
  await sync(p.pc);
  expect((await item(p.pc, "tutor")).title).toBe("Phone, after seeing it");
  await same(p);
  await end(p);
});

test("S5 A repeating task never doubles up", async ({ browser }) => {
  const p = await pairUp(browser, { empty: true });
  await p.pc.evaluate(() => window.help.seed([], [{ id: "walk", title: "Walk", date: "2027-01-06", repeat: { freq: "day", every: 1 } }]));
  await connect(p);
  p.state.online = false;
  // Two days pass on both while they are apart, so each makes the copies itself. One is ticked on the PC only.
  for (const page of [p.pc, p.phone]) {
    await page.clock.setFixedTime(new Date("2027-01-08T09:00:00+11:00"));
    await page.evaluate(() => void dispatchEvent(new Event("focus")));
    await expect.poll(async () => (await items(page)).length).toBe(3);
  }
  const second = (await items(p.pc)).find((i) => i.date === "2027-01-07")!;
  await edit(p.pc, second.id, { done: true });
  p.state.online = true;
  await sync(p.pc);
  await same(p);
  expect((await items(p.phone)).map((i) => [i.date, i.done]).sort()).toEqual([["2027-01-06", false], ["2027-01-07", true], ["2027-01-08", false]]);
  await end(p);
});

test("S6 Four active goals become three, the same three on both", async ({ browser }) => {
  const p = await pairUp(browser, { empty: true });
  await p.pc.evaluate(() => window.help.seed([{ id: "g1", name: "One" }, { id: "g2", name: "Two" }], []));
  await connect(p);
  p.state.online = false;
  const add = (page: Page, id: string, rank: number) => page.evaluate(([id, rank]) => window.help.seed([{ id: id as string, name: id as string, rank: rank as number }], []), [id, rank] as const);
  await add(p.pc, "pc", 10);
  await add(p.phone, "phone", 20);
  p.state.online = true;
  await sync(p.pc);
  await sync(p.pc);
  await same(p);
  expect(await p.phone.evaluate(() => [...window.help.store.goals.values()].filter((g) => g.status === "active").map((g) => g.id).sort())).toEqual(["g1", "g2", "pc"]);
  await end(p);
});

test("S7 Theme and text size stay on their own device, the name travels", async ({ browser }) => {
  const p = await pairUp(browser, { empty: true });
  await p.pc.evaluate(() => void (location.hash = "#/settings/general"));
  await p.pc.getByRole("textbox", { name: "Name" }).fill("Sam");
  await p.pc.waitForTimeout(400);
  await p.phone.evaluate(() => void (location.hash = "#/settings/general"));
  await p.phone.getByRole("radio", { name: "Dark" }).check({ force: true });
  await connect(p);
  await p.phone.evaluate(() => void (location.hash = "#/settings/general"));
  await expect(p.phone.getByRole("textbox", { name: "Name" })).toHaveValue("Sam");
  expect(await p.phone.locator("html").getAttribute("data-theme")).toBe("dark");
  expect(await p.pc.locator("html").getAttribute("data-theme")).toBeNull();
  // Disconnecting keeps everything and stops the link.
  await p.pc.getByRole("button", { name: "Disconnect" }).click();
  await p.pc.getByRole("dialog").getByRole("button", { name: "Disconnect" }).click();
  await expect(p.pc.getByLabel("Code from your phone")).toBeVisible();
  await end(p);
});

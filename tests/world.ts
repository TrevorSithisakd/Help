import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { expect, item, sample, start } from "./helpers";
// @ts-expect-error It has no types.
import { INVITE, serve } from "./server.mjs";

/** Several copies of the app, a real copy of the sync server, and the app's own locking in between. */
export const WIRE = join(import.meta.dirname, "../src-tauri/target/debug/examples/wire");
export const PHONE = { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36" };
// Below the numbers that the system hands out to ordinary connections, so that none of those can be in the way.
let port = 22000 + Number(process.env.TEST_PARALLEL_INDEX ?? 0) * 20;

export class World {
  folder = mkdtempSync(join(tmpdir(), "help-server-"));
  port = ++port;
  url = `http://127.0.0.1:${this.port}`;
  server: { stop(): Promise<void> } | null = null;
  contexts: BrowserContext[] = [];
  live: ChildProcess[] = [];
  /** What the server is told when it starts, besides the usual */
  more: Record<string, string> = {};
  constructor(private browser: Browser) {}
  async up() { this.server = await serve(this.port, this.folder, this.more); }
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
    const page = filled ? await sample(context, "#/settings/sync") : await start(context, "#/settings/sync");
    await connect(page);
    return page;
  }
}
/** Gives the page a way to the server, and remembers the copies it asked for. */
export const connect = (page: Page) => page.evaluate(async () => {
  const w = window as never as { talk(what: string, more: unknown[], body?: string): Promise<{ bad?: string; out?: string }>; listenTo(c: string | null): Promise<void>; news: unknown; copies: string[]; lists: unknown[] };
  w.copies = [];
  w.lists = [];
  const go = async (what: string, more: unknown[], body?: string) => { const r = await w.talk(what, more, body); if (r.bad !== undefined) throw r.bad; return r.out!; };
  await window.help.startRelay({
    ready: async () => true, code: (c) => go("code", c === undefined ? [] : [c]), make: async (c, i) => void (await go("make", [c, i])),
    pull: async (c, n) => JSON.parse(await go("pull", [c, n])), push: async (c, b, n) => Number(await go("push", n === undefined ? [c] : [c, n], b)),
    erase: async (c) => void (await go("erase", [c])), discord: async (c, what, hook) => void (await go("discord", [c, what, hook])), remind: async (c, at, id, list) => { await go("remind", [c, at, id], list); w.lists.push(JSON.parse(list)); },
    live: (c) => w.listenTo(c), on: async (news) => void (w.news = news), copy: async (n) => void w.copies.push(n),
  });
});
export const edit = (page: Page, id: string, set: object, tbl = "items") => page.evaluate(([id, set, tbl]) => window.help.store.save([{ tbl, id, set } as never]), [id, set, tbl] as const);
export const sync = (page: Page) => page.evaluate(() => window.help.syncAnywhere());
export const all = (page: Page) => page.evaluate(async () => {
  const d = await window.help.dump();
  return { items: d.items, goals: d.goals, me: d.settings.map(({ theme: _, textSize: __, notify: ___, ...s }) => s) };
});
export const same = async (a: Page, b: Page) => expect(await all(b)).toEqual(await all(a));
export const on = (page: Page) => page.getByText("Changes go across on any network.");
export async function turnOn(page: Page) {
  await page.getByRole("button", { name: "Turn On" }).click();
  await page.getByLabel("Invite code").fill(INVITE);
  await page.getByRole("button", { name: "Turn On" }).click();
  await expect(on(page)).toBeVisible();
  return page.getByLabel("Recovery code", { exact: true }).innerText();
}
export async function joinWith(page: Page, code: string) {
  await page.getByRole("button", { name: "Use Recovery Code" }).click();
  await page.getByLabel("Recovery code").fill(code);
  await page.getByRole("button", { name: "Turn On" }).click();
  await expect(on(page)).toBeVisible();
}
export const title = async (page: Page, id: string) => (await item(page, id))?.title;
export const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [join(d, f)]));

export const HOOK = `https://discord.com/api/webhooks/123456789012345678/${"aB-_".repeat(17)}`;
export type Post = { content: string; allowed_mentions: unknown; flags: number; at: number; url: string };
/** Stands in for Discord: keeps what was posted, and answers what the test says. The server must not have started yet. */
export async function fakeDiscord(w: World) {
  const posts: Post[] = [], d = { posts, answer: () => [200, { id: "1" }] as [number, object | string, Record<string, string>?], close: () => void server.close() };
  const server = createServer((q, r) => {
    let body = "";
    q.on("data", (b) => (body += b));
    q.on("end", () => {
      const [status, said, headers] = d.answer();
      if (status < 300) posts.push({ ...JSON.parse(body), at: Date.now(), url: q.url });
      r.writeHead(status, headers).end(typeof said === "string" ? said : JSON.stringify(said));
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  w.more.DISCORD = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return d;
}

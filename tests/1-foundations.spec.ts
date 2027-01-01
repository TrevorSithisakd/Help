import { execSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Item } from "../src/data/types";
import { block, dragTo, expect, goTo, item, middle, records, restart, row, sample, spot, start, test } from "./helpers";
import { files } from "./files";

const root = join(import.meta.dirname, "..");

test("F1 Builds cleanly", () => {
  test.setTimeout(240_000);
  const dir = mkdtempSync(join(tmpdir(), "help-"));
  try {
    for (const f of ["src", "tests", "package.json", "package-lock.json", "tsconfig.json", "vite.config.ts", "index.html"]) cpSync(join(root, f), join(dir, f), { recursive: true });
    const run = (c: string) => execSync(c, { cwd: dir, encoding: "utf8", stdio: "pipe" });
    run("npm ci --prefer-offline --no-audit --no-fund");
    run("npx tsc --noEmit");
    expect(run("npx vite build")).toContain("built in");
    // The helpers that the checks use must not reach a normal build.
    const js = files(join(dir, "dist")).filter((f) => f.endsWith(".js")).map((f) => readFileSync(f, "utf8")).join("");
    expect(js).not.toContain("window.help");
    expect(js).not.toContain("replayed");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("F2 Works offline", async ({ context }) => {
  const outside: string[] = [];
  await context.route((u) => u.hostname !== "localhost", (r) => r.abort());
  context.on("request", (r) => new URL(r.url()).hostname !== "localhost" && !/^(data|blob):/.test(r.url()) && outside.push(r.url()));
  context.on("page", (p) => p.on("websocket", (w) => outside.push(w.url())));
  const page = await sample(context);
  for (const [hash, seen] of [["#/week/2027-01-06", "Lecture"], ["#/day/2027-01-06", "Phone bill"], ["#/month/2027-01-06", "Coast trip"], ["#/item/readme", "Links"], ["#/item/due", "Assignment due"], ["#/goal/app", "Milestones"], ["#/goals", "All Goals"]]) {
    await goTo(page, hash);
    await expect(page.locator(".body").getByText(seen).first().or(page.locator(`textarea:text("${seen}")`)).first()).toBeVisible();
  }
  // Real outside connections are switched off too, and the app opens again from its own files.
  const again = await restart(page, "#/week/2027-01-06");
  await expect(block(again, "lec1")).toBeVisible();
  expect(outside).toEqual([]);
  expect((again as never as { errors: string[] }).errors).toEqual([]);
});

test("F3 Data survives a restart", async ({ context }) => {
  let page = await start(context);
  // A goal, a task, an event and a page, all made through the screen.
  await page.getByRole("button", { name: "Add Goal" }).click();
  await page.getByLabel("Goal name").fill("Learn the cello");
  await page.getByRole("textbox", { name: "Success looks like" }).fill("Play one full song");
  await page.getByLabel("Due").fill("2027-05-01");
  await page.getByRole("button", { name: "Teal" }).click();
  await page.getByRole("button", { name: "Add Milestone" }).click();
  await page.getByRole("textbox", { name: "Milestone", exact: true }).fill("Hold the bow properly");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("textbox", { name: "Add a task" }).fill("practice scales tomorrow 7pm 45 min every week #learn");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Event" }).click();
  await page.getByRole("textbox", { name: "Add an event" }).fill("lesson friday 4pm 1 hour #learn");
  await page.keyboard.press("Enter");
  await goTo(page, "#/week/2027-01-06");
  await page.getByRole("link", { name: /practice scales/ }).click();
  await page.getByLabel("Energy").selectOption("high");
  await page.getByRole("textbox", { name: "Done when" }).fill("Two octaves, no stops");
  await page.getByRole("textbox", { name: "Notes" }).fill("Slow first. “Then” faster & cleaner <3");
  await page.getByRole("button", { name: "Add Subtask" }).click();
  await page.getByRole("textbox", { name: "Subtask" }).fill("C major");
  await page.getByRole("checkbox", { name: "Complete C major" }).check();
  await page.getByRole("button", { name: "Add Link" }).click();
  await page.getByPlaceholder("Paste an address").fill("example.com/scales?x=1&y=é");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(400);
  const before = await records(page);
  const memory = await page.evaluate(() => JSON.stringify([[...window.help.store.items], [...window.help.store.goals]]));
  expect(before.items).toHaveLength(2);
  const task = JSON.parse(memory)[0].map((x: [string, Item]) => x[1]).find((i: Item) => i.kind === "task") as Item;
  expect(task).toMatchObject({ title: "practice scales", date: "2027-01-07", start: 1140, mins: 45, energy: "high", doneWhen: "Two octaves, no stops", repeat: { freq: "week", every: 1 } });
  expect(task.subtasks[0]).toMatchObject({ title: "C major", done: true });
  expect(task.links).toHaveLength(1);
  page = await restart(page);
  expect(await records(page)).toEqual(before);
  expect(JSON.parse(await page.evaluate(() => JSON.stringify([[...window.help.store.items], [...window.help.store.goals]])))).toEqual(JSON.parse(memory));
});

test("F4 Every change is logged", async ({ context }) => {
  const page = await sample(context, "#/week/2027-01-06");
  await block(page, "tutor").getByRole("checkbox").check();
  const from = await middle(row(page, "ch4"));
  await dragTo(page, from, await spot(page, "2027-01-08", 1080));
  await goTo(page, "#/item/readme");
  await page.getByLabel("Title", { exact: true }).fill("Finish the README");
  await page.getByRole("button", { name: "Change Goal" }).click();
  await page.getByRole("button", { name: "Pass statistics" }).click();
  await page.getByLabel("Repeat").selectOption("week1");
  await page.getByRole("textbox", { name: "Notes" }).fill("New notes");
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: "Mark Done" }).click();
  await goTo(page, "#/item/work");
  await page.getByRole("button", { name: "Delete Event" }).click();
  await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
  await goTo(page, "#/goal/climb");
  await page.getByRole("button", { name: "Orange" }).click();
  await page.getByRole("button", { name: "Delete Goal" }).click();
  const [now, rebuilt, log] = await page.evaluate(async () => [await window.help.dump(), await window.help.replayed(), await window.help.log()] as const);
  expect(now.items.length).toBeGreaterThan(40);
  expect(rebuilt).toEqual(now);
  expect(log.every((c, k) => c.seq === k + 1 && c.at && c.device && c.field)).toBe(true);
});

test("F5 Deletes are safe", async ({ context }) => {
  const page = await sample(context, "#/item/readme");
  const gone = async (n: number) => {
    for (const h of ["#/week/2027-01-06", "#/day/2027-01-06", "#/month/2027-01-06", "#/goal/app"]) {
      await goTo(page, h);
      if (h.includes("month")) await expect(page.locator('[data-day="2027-01-06"] a')).not.toHaveCount(0);
      const seen = h.includes("month") ? page.locator('[data-day="2027-01-06"] .month-item', { hasText: "Finish project README" }) : page.locator(".body").getByText("Finish project README", { exact: true });
      n ? await expect(seen.first()).toBeAttached() : await expect(seen).toHaveCount(0);
    }
    expect(await page.evaluate(() => window.help.search("README").items.filter((i) => i.id === "readme").length)).toBe(n);
  };
  await gone(1);
  const before = await item(page, "readme");
  await goTo(page, "#/item/readme");
  await page.getByRole("button", { name: "Delete Task" }).click();
  await gone(0);
  const raw = (await records(page)).items.find((i) => i.id === "readme")!;
  expect(raw).toMatchObject({ deleted: 1, title: "Finish project README" });
  await page.keyboard.press("Control+z");
  await gone(1);
  expect(await item(page, "readme")).toEqual(before);
  // The same for a goal.
  await goTo(page, "#/goal/climb");
  await page.getByRole("button", { name: "Delete Goal" }).click();
  await expect(page.locator(".sidebar").getByText("Climb a V5")).toHaveCount(0);
  expect((await records(page)).goals.find((g) => g.id === "climb")).toMatchObject({ deleted: 1, name: "Climb a V5" });
  await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".sidebar").getByText("Climb a V5")).toHaveCount(1);
  expect((await item(page, "climb1")).goal).toBe("climb");
});

test("F6 No AI", () => {
  const code = ["src", "src-tauri/src"].flatMap((d) => { try { return files(join(root, d)); } catch { return []; } });
  const more = ["package.json", "package-lock.json", "index.html", "src-tauri/Cargo.toml", "src-tauri/Cargo.lock", "src-tauri/tauri.conf.json"].map((f) => join(root, f)).filter((f) => { try { return statSync(f).isFile(); } catch { return false; } });
  expect(code.length).toBeGreaterThan(20);
  const model = /openai|anthropic|\bclaude\b|ollama|llama|langchain|gemini|mistral|cohere|hugging ?face|transformers|onnx|webllm|tensorflow|chatgpt|\bgpt-|candle-core|completions/i;
  const found = [...code, ...more].flatMap((f) => readFileSync(f, "utf8").split("\n").flatMap((l, k) => (model.test(l) ? [`${f}:${k + 1} ${l.trim().slice(0, 80)}`] : [])));
  expect(found).toEqual([]);
  // The app never asks the network for anything itself, apart from the updater and the sync server the owner allowed.
  const updater = join(root, "src-tauri/src/update.rs");
  const relay = join(root, "src-tauri/src/relay.rs");
  const calls = code.filter((f) => f !== updater && f !== relay).flatMap((f) => (/\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|reqwest|ureq/.test(readFileSync(f, "utf8")) ? [f] : []));
  expect(calls).toEqual([]);
  // Only the link to the person's own phone may open a connection, and it refuses any address outside the local network.
  const link = join(root, "src-tauri/src/link.rs");
  expect(code.filter((f) => f !== link).filter((f) => /TcpStream|TcpListener|UdpSocket|ToSocketAddrs/.test(readFileSync(f, "utf8")))).toEqual([]);
  expect(readFileSync(link, "utf8").match(/if !is_local\(to\.ip\(\)\)/g)).toHaveLength(1);
  // The sync server has one address, over an encrypted connection. The others stand for this machine and for refused ones, in tests.
  const server = readFileSync(relay, "utf8");
  expect(server.match(/pub const SERVER: &str = "(https:\/\/[a-z0-9.-]+)?";/g)).toHaveLength(1);
  expect(server.split("#[cfg(test)]")[0].replace(/pub const SERVER.*/, "").match(/https?:\/\/[^"\s]*/g)).toEqual(["http://127.0.0.1:", "https://"]);
  // The updater only knows this repository's releases page.
  expect(readFileSync(updater, "utf8").match(/https?:\/\/[^"\s]+/g)).toEqual(["https://github.com/TrevorSithisakd/Help/releases"]);
});

test("F7 Stays fast", async ({ context }) => {
  test.setTimeout(120_000);
  const day = (n: number) => new Date(Date.UTC(2026, 6, 1) + n * 864e5).toISOString().slice(0, 10);
  const many: Partial<Item>[] = [];
  const words = ["report", "garden", "invoice", "stretch", "chapter", "kitchen", "budget", "letter"];
  for (let i = 0; i < 5000; i++) many.push({ id: `t${i}`, title: `Task ${i} ${words[i % 8]}`, date: i % 10 ? day(i % 365) : null, start: i % 3 ? (i * 15) % 1380 : null, done: i % 4 === 0, goal: ["app", "stats", "climb", null][i % 4], notes: `<p>Some notes about ${words[(i * 3) % 8]} number ${i}, long enough to be like a real page of text.</p>` });
  for (let i = 0; i < 1000; i++) many.push({ id: `e${i}`, kind: "event", title: `Event ${i} ${words[i % 8]}`, date: day(i % 365), start: (i * 30) % 1380, mins: 60, ...(i < 50 ? { repeat: { freq: "week", every: 1 } } : {}) });
  let page = await sample(context, "#/month/2027-01-06", undefined, many);
  const time = (from: string, to: string, sel: string) =>
    page.evaluate(([to, sel]) => new Promise<number>((ok) => {
      const t = performance.now();
      location.hash = to;
      const look = () => (document.querySelector(sel) ? requestAnimationFrame(() => ok(performance.now() - t)) : requestAnimationFrame(look));
      look();
    }), [to, sel, from]);
  const opens = [];
  for (let k = 0; k < 3; k++) {
    await goTo(page, "#/month/2027-01-06");
    opens.push(await time("month", "#/week/2027-01-06", '[data-col="2027-01-06"] .block'));
  }
  // A fresh start, timed from outside, including opening the window and reading the saved planner.
  await page.close();
  const t0 = Date.now();
  page = await start(context, "#/week/2027-01-06");
  await page.locator(".block").first().waitFor();
  const cold = Date.now() - t0;
  const finds = [];
  const box = page.getByRole("searchbox");
  await box.click();
  for (const q of ["garden", "invoice 12", "number 4999", "launch"]) {
    finds.push(await page.evaluate((q) => new Promise<number>((ok) => {
      const el = document.getElementById("search") as HTMLInputElement;
      const t = performance.now();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, q);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      const look = () => (document.querySelector("[data-results]") && el.value === q ? ok(performance.now() - t) : requestAnimationFrame(look));
      look();
    }), q));
    await expect(page.locator("[data-results] a").first()).toBeVisible();
  }
  console.log(`      week ${opens.map(Math.round)} ms, from a fresh start ${Math.round(cold)} ms, search ${finds.map(Math.round)} ms`);
  expect(Math.max(...opens)).toBeLessThan(500);
  expect(Math.max(...finds)).toBeLessThan(100);
});

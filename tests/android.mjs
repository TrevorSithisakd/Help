/** Runs on an Android emulator in GitHub Actions: the released app opens, then the test copy pairs with a PC and syncs both ways. */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { _android, chromium } from "playwright";
import { GOALS, ITEMS } from "./sample.ts";

const APP = "planner.help.phone", WIRE = "src-tauri/target/debug/examples/wire", AT = "127.0.0.1:47950";
const run = (a) => execFileSync("adb", a, { maxBuffer: 1e8 });
/** The emulator sometimes drops its connection for a few seconds. A command that never reached it is sent again. */
const adb = (...a) => {
  for (let k = 0; ; k++) try { return run(a); } catch (e) {
    if (k === 8 || !/device offline|no devices/.test(String(e.stderr))) throw e;
    run(["wait-for-device"]);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
  }
};
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
mkdirSync("android-screens", { recursive: true });
let failed = 0, hide = false;
const check = (name, ok, more = "") => { console.log(`${ok ? "ok" : "FAILED"}: ${name}${ok ? "" : ` ${more}`}`); if (!ok) failed++; };
const until = async (fn, ms = 20_000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(300)) { try { const v = await fn(); if (v) return v; } catch {} } return null; };
const shot = (name) => {
  if (hide) return;
  adb("shell", "screencap", "-p", "/sdcard/s.png");
  adb("pull", "/sdcard/s.png", `android-screens/${name}.png`);
};
const front = () => adb("shell", "dumpsys", "activity", "activities").toString().match(/topResumedActivity=(.*)/)?.[1] ?? "";
const running = () => spawnSync("adb", ["shell", "pidof", APP], { encoding: "utf8" }).stdout.trim();

try {
  // The copy people install opens and stays open.
  adb("install", "Help_android.apk");
  adb("logcat", "-c");
  adb("shell", "am", "start", "-W", "-n", `${APP}/.MainActivity`);
  await wait(8000);
  check("the released app opens", running());
  shot("release");
  adb("uninstall", APP);

  adb("install", "test.apk");
  // Android's question would cover the screen. The released copy above shows it.
  adb("shell", "pm", "grant", APP, "android.permission.POST_NOTIFICATIONS");
  // A planner from before planners were locked, as an update would find it.
  rmSync("old.db", { force: true });
  const old = new DatabaseSync("old.db");
  old.exec("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL); INSERT INTO meta VALUES ('probe', 'readable words')");
  old.close();
  adb("push", "old.db", "/data/local/tmp/old.db");
  adb("shell", "chmod", "644", "/data/local/tmp/old.db");
  adb("shell", "run-as", APP, "cp", "/data/local/tmp/old.db", `/data/user/0/${APP}/planner.db`);
  adb("shell", "am", "start", "-W", "-n", `${APP}/.MainActivity`);
  const [device] = await _android.devices();
  device.setDefaultTimeout(20_000);
  const open = async () => { const p = await (await device.webView({ pkg: APP }, { timeout: 60_000 })).page(); await p.waitForFunction(() => window.help?.store, null, { timeout: 30_000 }); return p; };
  let phone = await open();
  check("the planner opens on the phone", true);
  const raw = (name) => adb("exec-out", "run-as", APP, "cat", `/data/user/0/${APP}/${name}`).toString("latin1");
  check("an older planner is locked, with everything in it", (await phone.evaluate(() => window.help.store.note("probe"))) === "readable words" && raw("planner.db").length > 1000 && !/SQLite format 3|readable words|CREATE TABLE/.test(raw("planner.db")), raw("planner.db").slice(0, 16));
  check("its key is kept locked by Android", raw("planner.key").length === 60, String(raw("planner.key").length));
  await phone.evaluate(() => void (location.hash = "#/settings/sync"));
  await phone.getByRole("button", { name: "Show Code" }).click();
  const code = (await phone.getByLabel("Code", { exact: true }).innerText()).replace(/\D/g, "");
  check("the phone shows a code", code.length === 6, code);
  console.log("address shown:", await phone.locator(".offer .t-callout").innerText().catch(() => "none"));
  shot("code");

  // The PC's half: the same screen in a browser, joined by the real link.
  adb("forward", "tcp:47950", "tcp:47823");
  const server = spawn("npx", ["vite", "preview", "--outDir", "dist-checks", "--port", "5198", "--strictPort"], { stdio: "ignore", detached: true });
  const pc = await (await chromium.launch()).newPage();
  await until(() => pc.goto("http://localhost:5198/"));
  await pc.waitForFunction(() => window.help?.store);
  await pc.evaluate(([g, i]) => window.help.seed(g, i), [GOALS, ITEMS]);
  await pc.exposeFunction("wire", (args, body) => { const r = spawnSync(WIRE, args, { input: body ?? "", encoding: "utf8", maxBuffer: 1e8 }); return r.status ? { bad: r.stderr.trim() } : { out: r.stdout.slice(0, -1) }; });
  await pc.evaluate(async (at) => {
    const go = async (args, body) => { const r = await window.wire(args, body); if (r.bad !== undefined) throw new Error(r.bad); return r.out; };
    const no = async () => { throw 0; };
    await window.help.startLink({ wait: no, offer: no, stopOffer: no, on: no, pair: async (c) => ({ address: "here", key: await go(["pair", at, c]) }), ask: async (_, k, b) => ({ address: "here", body: await go(["ask", at, k], b) }) });
  }, AT);
  await pc.evaluate((c) => window.help.connect(c, null), code);
  const count = (p) => p.evaluate(() => [...window.help.store.items.values()].filter((i) => !i.deleted).length);
  check("the PC's planner arrives on the phone", await until(async () => (await count(phone)) === (await count(pc))), `${await count(phone)} of ${await count(pc)}`);
  shot("paired");
  const title = (p, id) => p.evaluate((id) => window.help.store.items.get(id)?.title, id);
  const save = (p, id, set) => p.evaluate(([id, set]) => window.help.store.save([{ tbl: "items", id, set }]), [id, set]);
  await save(phone, "tutor", { title: "Changed on the phone" });
  check("a phone change reaches the PC", await until(async () => (await title(pc, "tutor")) === "Changed on the phone"));
  await save(pc, "readme", { title: "Changed on the PC" });
  check("a PC change reaches the phone", await until(async () => (await title(phone, "readme")) === "Changed on the PC"));

  // Closed by Android, changed on the PC meanwhile, then opened again.
  await pc.evaluate(() => window.help.seed([], [{ id: "late", title: "Left from before", date: "2026-12-01" }]));
  await until(async () => (await title(phone, "late")) === "Left from before");
  await phone.evaluate(() => window.help.store.setNote("settle-asked", null));
  await phone.evaluate(() => window.help.store.flush());
  adb("shell", "am", "force-stop", APP);
  await save(pc, "readme", { title: "Changed while the phone was off" });
  await wait(3000);
  adb("shell", "am", "start", "-W", "-n", `${APP}/.MainActivity`);
  phone = await open();
  check("the phone kept its planner", (await count(phone)) === (await count(pc)));
  // The first look of the day shows what is overdue. Before 4 am it is still the evening before.
  if (await phone.evaluate(() => new Date().getHours() >= 4)) {
    const sheet = phone.getByRole("dialog", { name: /overdue/ });
    check("the first look of the day shows what is overdue", await until(() => sheet.isVisible()));
    shot("settle");
    await sheet.locator('[data-settle="late"]').getByRole("button", { name: "Today" }).click();
    check("one press moves it to today", await phone.evaluate(() => { const d = new Date(); return window.help.store.items.get("late").date === `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }));
    await sheet.getByRole("button", { name: "Close" }).click();
  }
  check("it catches up after opening again", await until(async () => (await title(phone, "readme")) === "Changed while the phone was off", 40_000));
  for (const [name, hash] of [["today", "#/today"], ["calendar", "#/day"], ["month", "#/month"], ["task", "#/item/readme"], ["goals", "#/goals"], ["goal", "#/goal/app"], ["settings", "#/settings"]]) {
    await phone.evaluate((h) => void (location.hash = h), hash);
    await wait(900);
    shot(name);
  }
  // A morning summary and a reminder come on time with the app closed, and pressing the reminder opens its event.
  const left = 60 - Number(adb("shell", "date", "+%S").toString());
  if (left < 25) await wait((left + 1) * 1000);
  const due = await phone.evaluate(async () => {
    const n = new Date(), mins = n.getHours() * 60 + n.getMinutes(), day = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
    window.help.store.save([{ tbl: "settings", id: "me", set: { morning: mins + 1, summary: true, notify: true } }]);
    await window.help.seed([], [{ id: "bell", title: "Ring the bell", kind: "event", date: day, start: mins + 1, alerts: [0] }, { id: "cat", title: "Feed the cat", date: day, start: mins + 1, alerts: [0] }]);
    return window.Phone.canNotify();
  });
  check("notifications are allowed", due);
  await wait(3000);
  adb("shell", "input", "keyevent", "KEYCODE_HOME");
  // Android only closes an app this way once it has settled in the background, which can take a few seconds.
  check("the app is closed", await until(async () => { adb("shell", "am", "kill", APP); await wait(1000); return !running(); }));
  const shown = () => adb("shell", "dumpsys", "notification", "--noredact").toString();
  check("the reminder comes with the app closed", await until(() => shown().includes("Ring the bell") && shown().includes("Now, "), 90_000));
  check("the morning summary comes with the app closed", await until(() => /android\.title=String \([A-Z][a-z]+day: /.test(shown()), 15_000), shown().split("\n").filter((l) => l.includes("android.title")).join());
  adb("shell", "cmd", "statusbar", "expand-notifications");
  await wait(2000);
  shot("notifications");
  /** Where words are on the screen, looking below a line of text when one is given. */
  const find = (words, below) => {
    adb("shell", "uiautomator", "dump", "/sdcard/s.xml");
    const all = [...adb("shell", "cat", "/sdcard/s.xml").toString().matchAll(/text="([^"]*)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)].map(([, text, ...b]) => ({ text, x: (+b[0] + +b[2]) >> 1, y: (+b[1] + +b[3]) >> 1 }));
    const from = below ? all.find((n) => n.text === below)?.y : 0;
    return from === undefined ? null : all.filter((n) => n.text.toLowerCase() === words.toLowerCase() && n.y >= from).sort((a, b) => a.y - b.y)[0];
  };
  const tap = (p) => adb("shell", "input", "tap", String(p.x), String(p.y));
  /** Presses a button on a notification, pulling it open first if its buttons are hidden. */
  const button = async (title, name) => until(async () => {
    const line = find(title), b = line && find(name, title);
    if (b && b.y - line.y < 400) return tap(b), true;
    if (line) adb("shell", "input", "swipe", String(line.x), String(line.y), String(line.x), String(line.y + 350), "400");
    await wait(1000);
    return false;
  }, 30_000);
  const prefs = () => adb("shell", "run-as", APP, "cat", `/data/user/0/${APP}/shared_prefs/reminders.xml`).toString().replaceAll("&quot;", '"');
  // What is on the screen now. The longer list above also remembers the ones that are gone.
  const there = (id) => adb("shell", "cmd", "notification", "list").toString().includes(`|${id}@`);
  check("the task's reminder is there", there("cat"), adb("shell", "cmd", "notification", "list").toString());
  check("Done is there on a task's notification", await button("Feed the cat", "Done"));
  check("the planner hears of it with the app closed", await until(() => /name="answers">\[\]</.test(prefs()), 60_000), prefs().match(/name="answers">.*/)?.[0]);
  check("its notification is gone, and the app didn't open", (await until(() => !there("cat"), 5000)) && there("bell") && !front().includes(APP), front() + adb("shell", "cmd", "notification", "list"));
  shot("done");
  adb("shell", "cmd", "statusbar", "expand-notifications");
  await wait(1500);
  tap(find("Ring the bell"));
  phone = await open();
  check("pressing it opens the event", await until(() => phone.evaluate(() => location.hash === "#/item/bell")), await phone.evaluate(() => location.hash));
  check("the event is on the screen", await until(() => phone.getByLabel("Title", { exact: true }).evaluate((e) => e.value === "Ring the bell" && e.checkVisibility() && e.getBoundingClientRect().height > 10)));
  await wait(1500);
  shot("opened");
  check("the task is done in the planner", await phone.evaluate(() => window.help.store.items.get("cat")?.done === true));
  // Snooze, this time with the app still there behind the home screen. A new list must not lose what was snoozed.
  await phone.evaluate(async () => {
    const n = new Date(), mins = n.getHours() * 60 + n.getMinutes(), day = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
    await window.help.seed([], [{ id: "plant", title: "Water the plant", date: day, start: mins + 1, alerts: [0] }]);
  });
  await wait(3000);
  adb("shell", "input", "keyevent", "KEYCODE_HOME");
  await until(() => shown().includes("Water the plant"), 75_000);
  adb("shell", "cmd", "statusbar", "expand-notifications");
  await wait(1500);
  check("Snooze is there too", await button("Water the plant", "Snooze 10 min"));
  const waits = () => JSON.parse(prefs().match(/name="list">(.*?)</)[1].replaceAll("&amp;", "&").replaceAll("&lt;", "<")).filter((r) => r.snoozed).map((r) => r.title).join();
  check("it comes back later", await until(() => waits() === "Water the plant"), waits());
  adb("shell", "cmd", "statusbar", "collapse");
  adb("shell", "am", "start", "-W", "-n", `${APP}/.MainActivity`);
  await phone.evaluate(() => window.help.seed([], [{ id: "later", title: "Something else", date: "2030-01-01" }, { id: "soon", title: "New reminder", date: new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10), start: 600 }]));
  check("a new list keeps it", await until(() => prefs().includes("New reminder")) && waits() === "Water the plant", waits());

  // Adding from outside: a link shared from another app, and the button in Quick Settings. Afterwards the app before is back on the screen.
  const words = phone.getByLabel("Add a task"), behind = () => until(() => !front().includes(APP), 15_000), titles = () => phone.evaluate(() => [...window.help.store.items.values()].slice(-1).map((i) => [i.title, i.links[0]?.url ?? ""].join())[0]);
  adb("shell", "am", "start", "-n", "com.android.settings/.Settings");
  await until(() => front().includes("settings"));
  adb("shell", "am", "start", "-a", "android.intent.action.SEND", "-t", "text/plain", "--es", "android.intent.extra.SUBJECT", "Shared\\ page", "--es", "android.intent.extra.TEXT", "https://example.com/a", "-n", `${APP}/.MainActivity`);
  check("a shared page opens the Add sheet", await until(async () => (await words.isVisible()) && (await words.inputValue()) === "Shared page", 20_000), front());
  shot("shared");
  await phone.getByRole("dialog", { name: "Add" }).getByRole("button", { name: "Add", exact: true }).click();
  check("the app before comes back", await behind(), front());
  check("the shared page is a task with its link", (await titles()) === "Shared page,https://example.com/a", await titles());
  const tile = `${APP}/planner.help.phone.AddTile`;
  // As a person does it: the button in Settings, then Android's own question.
  const tiles = () => adb("shell", "settings", "get", "secure", "sysui_qs_tiles").toString().trim();
  adb("shell", "am", "start", "-W", "-n", `${APP}/.MainActivity`);
  await phone.evaluate(() => void (location.hash = "#/settings/add"));
  await phone.getByRole("button", { name: "Add the Button" }).click();
  await wait(1500);
  shot("ask-tile");
  check("Android asks about the button", await until(() => { const p = find("Add tile"); return p && (tap(p), true); }), front());
  check("the button is there, after the others", await until(() => tiles().endsWith(`custom(${tile})`) || tiles().endsWith("custom(planner.help.phone/.AddTile)")), tiles());
  check("Settings says that it was added", await until(() => phone.getByText("Added", { exact: true }).isVisible()));
  console.log("Tiles:", tiles());
  shot("added-tile");
  adb("shell", "cmd", "statusbar", "expand-settings");
  await wait(2000);
  const words1 = () => { adb("shell", "uiautomator", "dump", "/sdcard/s.xml"); return [...adb("shell", "cat", "/sdcard/s.xml").toString().matchAll(/(?:text|content-desc)="([^"]+)"/g)].map((m) => m[1]).join(" | "); };
  for (let k = 0; k < 6 && !find("Add a Task"); k++) { console.log(`Page ${k}:`, words1()); adb("shell", "input", "swipe", "950", "1000", "100", "1000", "350"); await wait(2000); }
  check("it shows in Quick Settings", !!find("Add a Task"), words1());
  shot("tile");
  const pen = find("Edit tiles") ?? { x: 969, y: 1501 };
  tap(pen);
  await wait(2500);
  shot("edit-tile");
  console.log("Editing:", words1());
  adb("shell", "input", "keyevent", "KEYCODE_BACK");
  // Asked a second time, Android answers at once, and Settings passes that on.
  adb("shell", "cmd", "statusbar", "collapse");
  adb("shell", "am", "start", "-W", "-n", `${APP}/.MainActivity`);
  await phone.getByRole("button", { name: "Add It Again" }).click();
  check("asking again says it is already there", await until(() => phone.getByText("already there").first().isVisible()));
  adb("shell", "cmd", "statusbar", "collapse");
  await phone.evaluate(() => void (location.hash = "#/today"));
  adb("shell", "am", "start", "-n", "com.android.settings/.Settings");
  await until(() => front().includes("settings"));
  adb("shell", "cmd", "statusbar", "click-tile", tile);
  check("the button in Quick Settings opens it too", await until(async () => front().includes(APP) && (await words.isVisible()) && (await words.inputValue()) === "", 20_000), front());
  await words.fill("From the button");
  await phone.getByRole("dialog", { name: "Add" }).getByRole("button", { name: "Add", exact: true }).click();
  check("and the app before comes back again", (await behind()) && (await titles()) === "From the button,", `${front()} ${await titles()}`);
  adb("shell", "am", "start", "-W", "-n", `${APP}/.MainActivity`);
  check("opening Help itself shows no sheet", await until(() => front().includes(APP)) && !(await words.isVisible()));

  // Syncing anywhere, through the server that is really online. Another device joins with the recovery code, and the planner is erased afterwards.
  const invite = (process.env.INVITE ?? "").split(",")[0].trim();
  if (invite) {
    const online = readFileSync("src-tauri/src/relay.rs", "utf8").match(/SERVER: &str = "(.+?)"/)[1];
    const other = (what, more = [], body = "") => { const r = spawnSync(WIRE, ["relay", what, online, ...more.map(String)], { input: body, encoding: "utf8", maxBuffer: 1e8 }); return r.status ? { bad: r.stderr.trim() } : { out: r.stdout.trim() }; };
    await phone.evaluate(() => void (location.hash = "#/settings/sync"));
    await phone.getByRole("button", { name: "Turn On" }).click();
    // The code is private and this log isn't, so GitHub hides it, and no picture is taken while it is on the screen.
    console.log(`::add-mask::${invite}`);
    hide = true;
    await phone.getByLabel("Invite code").fill(invite);
    await phone.getByRole("button", { name: "Turn On" }).click();
    const on = await until(() => phone.getByText("Changes go across on any network.").isVisible());
    hide = !on;
    check("the phone syncs through the server", on, await phone.getByRole("region", { name: "Sync" }).innerText());
    const key = (await phone.getByLabel("Recovery code", { exact: true }).innerText()).replace(/\s/g, "");
    const got = JSON.parse(other("pull", [key, 0]).out ?? "{}");
    check("another device can read it with the recovery code", got.parcels?.length && JSON.stringify(got).includes("Ring the bell"), JSON.stringify(got).slice(0, 200));
    await phone.evaluate(() => void (location.hash = "#/today"));
    shot("anywhere");
    other("push", [key], JSON.stringify({ v: 1, fields: 1, changes: [{ seq: 1, at: new Date(Date.now() + 1000).toISOString(), device: "other", tbl: "items", row: "readme", field: "title", value: '"Changed far away"' }] }));
    check("a change from far away arrives by itself", await until(async () => (await title(phone, "readme")) === "Changed far away", 10_000));
    check("the safety copy was made first", adb("shell", "run-as", APP, "find", ".", "-name", "before-sync-anywhere.db").toString().trim());

    // With the app closed, Android looks for changes now and then. Here it is told to do so now.
    await phone.evaluate(() => window.help.store.flush());
    adb("shell", "input", "keyevent", "KEYCODE_HOME");
    check("the app is closed again", await until(async () => { adb("shell", "am", "kill", APP); await wait(1000); return !running(); }));
    const tomorrow = adb("shell", "date", "-d", "@" + (Math.floor(Date.now() / 1000) + 86_400), "+%Y-%m-%d").toString().trim();
    const later = new Date(Date.now() + 2000).toISOString();
    other("push", [key], JSON.stringify({ v: 1, fields: 1, changes: Object.entries({ title: "Bell from far away", date: tomorrow, start: 600, done: false }).map(([field, v], k) => ({ seq: k + 2, at: later, device: "other", tbl: "items", row: "bell", field, value: JSON.stringify(v) })) }));
    adb("logcat", "-c");
    const list = () => adb("shell", "run-as", APP, "cat", "shared_prefs/reminders.xml").toString();
    console.log(adb("shell", "cmd", "jobscheduler", "run", "-f", APP, "7").toString().trim());
    const heard = await until(() => list().includes("Bell from far away") && list().includes(`${tomorrow}T10:00`), 60_000);
    check("the closed app hears about a change and plans its reminder", heard, adb("logcat", "-d", "-t", "300").toString().split("\n").filter((l) => /help|rust|AndroidRuntime|chromium|JobS/i.test(l)).slice(-30).join("\n"));
    check("no screen opened for it", !front().includes(APP), front());
    adb("shell", "am", "start", "-W", "-n", `${APP}/.MainActivity`);
    phone = await open();
    check("the change is there when the app opens", (await title(phone, "bell")) === "Bell from far away");
    // While the app is only in the background, its own page looks.
    adb("shell", "input", "keyevent", "KEYCODE_HOME");
    await wait(2000);
    other("push", [key], JSON.stringify({ v: 1, fields: 1, changes: [{ seq: 9, at: new Date(Date.now() + 2000).toISOString(), device: "other", tbl: "items", row: "bell", field: "title", value: '"Bell once more"' }] }));
    adb("shell", "cmd", "jobscheduler", "run", "-f", APP, "7");
    check("the app in the background hears about a change too", await until(() => list().includes("Bell once more"), 60_000));
    adb("shell", "am", "start", "-W", "-n", `${APP}/.MainActivity`);
    phone = await open();
    await phone.evaluate(() => void (location.hash = "#/settings/sync"));
    await phone.getByRole("button", { name: "Turn Off", exact: true }).click();
    await phone.getByRole("button", { name: "Turn Off Everywhere" }).click();
    check("turning it off erases the server's copy", await until(() => other("pull", [key, 0]).bad === "no planner"));
  } else console.log("no invite code, so syncing anywhere wasn't tried");

  // The day's backup is on the phone, and a copy can be saved somewhere else.
  const kept = () => adb("shell", "run-as", APP, "find", ".", "-name", "planner-*.json").toString().trim();
  check("the day's backup is made", await until(() => phone.evaluate(() => window.help.startBackups()).then(() => wait(1500)).then(kept)), kept());
  check("the backup is locked", raw(kept().split("\n")[0].replace(/^\.\//, "")).startsWith("help-locked-1"));
  const press = async (word) => {
    const at = await until(() => { adb("shell", "uiautomator", "dump", "/sdcard/s.xml"); return adb("shell", "cat", "/sdcard/s.xml").toString().match(new RegExp(`text="${word}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`, "i")); });
    const [, a, b, c, d] = at.map(Number);
    adb("shell", "input", "tap", String((a + c) >> 1), String((b + d) >> 1));
  };
  await phone.evaluate(() => { addEventListener("phone-saved", (e) => (window.savedAs = e.detail)); window.Phone.save("help-backup.json", window.help.backupText()); });
  check("the phone asks where to save a copy", await until(() => /documentsui/i.test(front())), front());
  await wait(1500);
  shot("save");
  await press("Save");
  check("the copy is saved there", (await until(() => phone.evaluate(() => window.savedAs))) === "ok" && adb("shell", "find /sdcard/Download /sdcard/Documents -name 'help-backup*' -size +1k").toString().trim());

  // The app replaces itself. The first time, Android wants the person to allow it in its settings.
  const before = await count(phone), updated = () => adb("shell", "dumpsys", "package", APP).toString().match(/lastUpdateTime=(.*)/)?.[1];
  const first = updated(), copy = `/data/user/0/${APP}/cache/new.apk`;
  adb("push", "test.apk", "/data/local/tmp/new.apk");
  adb("shell", "chmod", "644", "/data/local/tmp/new.apk");
  adb("shell", "run-as", APP, "cp", "/data/local/tmp/new.apk", copy);
  await phone.evaluate(async (at) => { await window.help.store.flush(); window.Phone.install(at); }, copy);
  check("Android's setting for updates opens", await until(() => /settings/i.test(front())), front());
  await wait(1500);
  shot("allow");
  adb("shell", "appops", "set", APP, "REQUEST_INSTALL_PACKAGES", "allow");
  adb("shell", "input", "keyevent", "KEYCODE_BACK");
  const replaced = await until(() => updated() !== first, 60_000);
  if (!replaced) shot("failed");
  check("the app replaces itself without another question", replaced, front());
  check("a notification offers to open it again", await until(() => shown().includes("Help is updated"), 30_000));
  adb("shell", "cmd", "statusbar", "expand-notifications");
  await wait(2000);
  shot("updated");
  adb("shell", "cmd", "statusbar", "collapse");
  adb("shell", "am", "start", "-W", "-n", `${APP}/.MainActivity`);
  phone = await open();
  check("the planner is the same after the update", (await count(phone)) === before, `${await count(phone)} of ${before}`);
  process.kill(-server.pid);
} catch (e) {
  check("the test ran to the end", false, String(e));
  try { shot("failed"); } catch {}
  console.log(adb("logcat", "-d", "-t", "400").toString().split("\n").filter((l) => /planner|tauri|rust|AndroidRuntime|chromium|FATAL/i.test(l)).slice(-60).join("\n"));
}
// Small copies go into the log, where they can be read without downloading anything.
const small = await (await chromium.launch()).newPage({ viewport: { width: 412, height: 915 } });
for (const f of ["release", "code", "settle", "today", "calendar", "settings", "notifications", "opened", "shared", "ask-tile", "added-tile", "tile", "edit-tile", "anywhere", "save", "allow", "updated", "failed"]) try {
  await small.setContent(`<body style="margin:0"><img style="width:412px" src="data:image/png;base64,${readFileSync(`android-screens/${f}.png`).toString("base64")}">`);
  console.log(`PICTURE ${f} ${(await small.screenshot({ type: "jpeg", quality: 55 })).toString("base64")}`);
} catch {}
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);

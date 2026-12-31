/** Installs an older release on Windows, updates it from inside the app, and checks that the planner is still there.
 *  Run by the Windows workflow after each release: node tests/update-on-windows.mjs <old installer> <new version> */
import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

const [installer, wanted] = process.argv.slice(2);
const app = join(process.env.LOCALAPPDATA, "Help", "help.exe");
const ps = (command) => execFileSync("powershell", ["-NoProfile", "-Command", command], { encoding: "utf8" }).trim();
const version = () => (existsSync(app) ? ps(`(Get-Item '${app}').VersionInfo.ProductVersion`) : "");
const running = () => ps("@(Get-Process help -ErrorAction SilentlyContinue).Count") !== "0";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, test, seconds = 120) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(1000)) if (await test()) return console.log(`ok: ${what}`);
  throw new Error(`gave up waiting: ${what}`);
}
/** Opens the app with a port that lets this script click in its window. */
async function open() {
  spawn(app, { detached: true, stdio: "ignore", env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9222" } }).unref();
  let browser;
  await until("the app opened", async () => (browser = await chromium.connectOverCDP("http://127.0.0.1:9222").catch(() => null)));
  await until("its window loaded", () => browser.contexts()[0]?.pages()[0]);
  const page = browser.contexts()[0].pages()[0];
  await page.locator(".toolbar").waitFor();
  return page;
}

execFileSync(resolve(installer), ["/S"]);
const old = version();
console.log(`installed ${old}`);
if (old === wanted) throw new Error("the old installer is already the new version");

let page = await open();
await page.getByRole("button", { name: "Add", exact: true }).click();
await page.keyboard.type("Survives the update");
await page.keyboard.press("Enter");
await page.getByText("Survives the update").first().waitFor();
const update = page.getByRole("button", { name: "Update", exact: true });
await update.waitFor({ timeout: 180_000 });
console.log("ok: the app offered the update");
await update.click();
await page.getByRole("button", { name: "Update and Restart" }).click();

await until(`${wanted} replaced ${old}`, () => version() === wanted);
await until("the app opened again by itself", running);
await wait(5000);
ps("Stop-Process -Name help -Force");
await wait(3000);
page = await open();
await page.getByText("Survives the update").first().waitFor();
console.log("ok: the task is still there");
await wait(15_000);
if (await page.getByRole("button", { name: "Update", exact: true }).count()) throw new Error("the new version still offers an update");
console.log("ok: no further update is offered");
process.exit(0);

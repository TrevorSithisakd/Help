/** Runs the Build 1 checks: `npm run check`, or `npm run check -- C3` for some of them. */
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";

const run = (cmd, env = {}) => spawnSync(cmd, { shell: true, stdio: "inherit", env: { ...process.env, ...env } }).status === 0;
rmSync("test-results", { recursive: true, force: true });
if (!run("npx vite build --outDir dist-checks --logLevel warn", { VITE_CHECKS: "1" })) process.exit(1);
if (!run("npx vite build -c vite.background.ts --logLevel warn")) process.exit(1);
// The other half of the link, for the sync tests.
if (!run("cargo build --quiet --example wire --manifest-path src-tauri/Cargo.toml")) process.exit(1);
const pick = process.argv.slice(2);
const only = pick.length ? ` -g "(^|\\s)(${pick.map((p) => (p.length === 1 ? p + "\\\\d+" : p)).join("|")}) "` : "";
run(`npx playwright test -c tests/playwright.config.ts --trace off --reporter=list,json${only}`, { PLAYWRIGHT_JSON_OUTPUT_FILE: resolve("test-results/result.json") });

const results = [];
const walk = (s) => ((s.specs ?? []).forEach((x) => results.push([x.title.split(" ")[0], x.tests[0].results.at(-1)?.status ?? "skipped"])), (s.suites ?? []).forEach(walk));
walk(JSON.parse(readFileSync("test-results/result.json", "utf8")));
const ids = [...readFileSync("docs/checks.md", "utf8").matchAll(/^\| ([FTGCPD]\d+) \|/gm)].map((m) => m[1]);
const wanted = ids.filter((i) => !pick.length || pick.some((p) => i === p || (p.length === 1 && i.startsWith(p))));
const got = new Map(results);
const passed = wanted.filter((i) => got.get(i) === "passed");
const failed = wanted.filter((i) => got.has(i) && !["passed", "skipped"].includes(got.get(i)));
const skipped = wanted.filter((i) => !got.has(i) || got.get(i) === "skipped");
console.log(`\n${passed.length} passed, ${failed.length} failed, ${skipped.length} skipped${failed.length ? `\nFailed: ${failed.join(", ")}` : ""}${skipped.length ? `\nNot run: ${skipped.join(", ")}` : ""}`);
// Tests for things added after the checks were locked. They must pass too, but don't count towards the 46.
const extra = results.filter(([i]) => !ids.includes(i));
const broken = extra.filter(([, r]) => r !== "passed").map(([i]) => i);
if (extra.length) console.log(`Added since: ${extra.length - broken.length} passed, ${broken.length} failed${broken.length ? `\nFailed: ${broken.join(", ")}` : ""}`);
process.exit(broken.length || failed.length || skipped.length ? 1 : 0);

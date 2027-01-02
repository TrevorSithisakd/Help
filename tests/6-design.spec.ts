import AxeBuilder from "@axe-core/playwright";
import type { BrowserContext, Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { block, expect, goTo, item, items, sample, test } from "./helpers";
import { files } from "./files";

const root = join(import.meta.dirname, "..");
const SCREENS: [string, string][] = [["week", "#/week/2027-01-06"], ["day", "#/day/2027-01-06"], ["month", "#/month/2027-01-06"], ["card", "#/item/readme"], ["goal", "#/goal/app"]];

/** Runs a check on every screen, then with each menu and pop-up open. */
async function everywhere(page: Page, run: (where: string) => Promise<void>) {
  for (const [name, hash] of [...SCREENS, ["event", "#/item/team"], ["goals", "#/goals"], ["settings", "#/settings/general"], ["planning", "#/settings/planning"], ["notifications", "#/settings/notifications"]] as [string, string][]) {
    await goTo(page, hash);
    await run(name);
  }
  await goTo(page, "#/week/2027-01-06");
  await page.getByRole("button", { name: /^Filter/ }).click();
  await page.getByRole("dialog").getByLabel("Low", { exact: true }).check();
  await run("filter menu");
  await page.getByRole("button", { name: "Show Everything" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("gym tomorrow 6pm #climb");
  await run("add");
  await page.keyboard.press("Enter");
  await run("message");
  await page.keyboard.press("Control+z");
  await page.getByRole("button", { name: "Close message" }).click();
  await page.getByRole("searchbox").fill("lecture");
  await run("search");
  await page.keyboard.press("Escape");
  await goTo(page, "#/item/yoga/2027-01-07");
  await page.getByRole("button", { name: "Change Goal" }).click();
  await run("goal menu");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Delete Event" }).click();
  await run("question");
  await page.getByRole("button", { name: "Cancel" }).click();
}
const YOGA = { id: "yoga", kind: "event" as const, title: "Yoga", date: "2027-01-07", start: 1140, mins: 60, goal: "climb", repeat: { freq: "week" as const, every: 1 } };
const withYoga = async (context: BrowserContext) => {
  const page = await sample(context, "#/week/2027-01-06");
  await page.evaluate((y) => window.help.seed([], [y]), YOGA);
  return page;
};
const blank = (page: Page) => page.evaluate(() => {
  for (const i of window.help.store.items.values()) window.help.store.save([{ tbl: "items", id: i.id, set: { deleted: true } }], { undo: false });
  for (const g of window.help.store.goals.values()) window.help.store.save([{ tbl: "goals", id: g.id, set: { deleted: true } }], { undo: false });
});

test("D1 Text styles", async ({ context }) => {
  // Apple's Mac text styles as size/line height: large title, title 1, title 2, title 3, body and headline, callout, subheadline, footnote and captions.
  const STYLES = ["26/32", "22/26", "17/22", "15/20", "13/16", "12/15", "11/14", "10/13"];
  const page = await withYoga(context);
  const bad: string[] = [];
  const look = async (where: string) => {
    const found = await page.evaluate((ok) => {
      const out = new Set<string>();
      const see = (el: Element, text: string) => {
        const s = getComputedStyle(el);
        const v = `${parseFloat(s.fontSize)}/${parseFloat(s.lineHeight)}`;
        if (!ok.includes(v)) out.add(`${v} "${text.slice(0, 30)}"`);
      };
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const el = walk.currentNode.parentElement!;
        if (walk.currentNode.textContent!.trim() && el.getClientRects().length && !el.closest("script, style, option")) see(el, walk.currentNode.textContent!);
      }
      document.querySelectorAll("input:not([type=checkbox]), textarea, select").forEach((e) => see(e, (e as HTMLInputElement).value || (e as HTMLInputElement).placeholder));
      return [...out];
    }, STYLES);
    bad.push(...found.map((f) => `${where}: ${f}`));
  };
  await everywhere(page, look);
  await blank(page);
  for (const [n, h] of SCREENS.slice(0, 3)) (await goTo(page, h), await look(`empty ${n}`));
  expect(bad).toEqual([]);
});

test("D2 Control size", async ({ context }) => {
  const page = await withYoga(context);
  const bad: string[] = [];
  await everywhere(page, async (where) => {
    const found = await page.evaluate(() => {
      const out: string[] = [];
      for (const el of document.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [role=button], [role=textbox]")) {
        const r = el.getBoundingClientRect();
        if (!r.width || !el.checkVisibility()) continue;
        // The clickable part of a calendar block is the block, and a label carries clicks to its field.
        const hit = (el.matches(".block > a, .chip > a") ? el.parentElement! : (el.closest("label") ?? el)).getBoundingClientRect();
        const w = Math.max(r.width, hit.width), h = Math.max(r.height, hit.height);
        const standard = el.matches(".toolbar *, .btn, .icon-btn, .plain, select, input:not([type=checkbox]), textarea, .menu-item, .swatches button, .segment > *");
        const min = standard && !el.matches("[type=checkbox]") ? 28 : 20;
        if (w < min - 0.1 || h < min - 0.1) out.push(`${el.getAttribute("aria-label") ?? el.textContent!.slice(0, 24)} ${Math.round(w * 10) / 10}x${Math.round(h * 10) / 10}, needs ${min}`);
      }
      return [...new Set(out)];
    });
    bad.push(...found.map((f) => `${where}: ${f}`));
  });
  expect(bad).toEqual([]);
});

test("D3 Contrast", async ({ browser }) => {
  test.setTimeout(90_000);
  const scan = async (scheme: "light" | "dark") => {
    const context = await browser.newContext();
    const page = await withYoga(context);
    const bad: string[] = [];
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    const look = async (where: string) => {
      await page.waitForTimeout(250);
      const r = await new AxeBuilder({ page: page as never }).analyze();
      bad.push(...r.violations.flatMap((v) => v.nodes.map((n) => `${scheme} ${where}: ${v.id} ${n.target} ${n.any[0]?.message ?? v.help}`)));
    };
    await everywhere(page, look);
    await blank(page);
    for (const [n, h] of SCREENS.slice(0, 3)) (await goTo(page, h), await look(`empty ${n}`));
    await context.close();
    return bad;
  };
  expect((await Promise.all([scan("light"), scan("dark")])).flat()).toEqual([]);
});

test("D4 One palette", () => {
  const colour = /#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})\b(?!\/)|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|(?<![\w-])(?:white|black|gr[ae]y|silver|red|blue|green|orange|purple|pink|teal|yellow|navy|maroon|aqua|lime)(?=\s*[;!,)]|$)/i;
  const all = [...files(join(root, "src")), join(root, "index.html")].filter((f) => /\.(css|tsx?|html)$/.test(f) && !f.endsWith("design/tokens.css"));
  const loose = all.flatMap((f) => readFileSync(f, "utf8").split("\n").flatMap((l, k) => {
    // In code, only styles can hold a colour. Names such as "blue" there are goal colours that the palette defines.
    const where = f.endsWith(".css") || f.endsWith(".html") ? l : (l.match(/style=\{\{.*?\}\}|#[\da-f]{3,8}\b|(?:rgba?|hsla?|oklch)\(/gi) ?? []).filter((x) => !/^#(?:\/|$)/.test(x)).join(" ");
    return colour.test(where) ? [`${f.slice(root.length)}:${k + 1} ${where.trim().slice(0, 80)}`] : [];
  }));
  expect(loose).toEqual([]);
  const tokens = readFileSync(join(root, "src/design/tokens.css"), "utf8");
  const defined = new Set([...tokens.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const used = new Set(all.flatMap((f) => [...readFileSync(f, "utf8").matchAll(/var\((--[\w-]+)/g)].map((m) => m[1])));
  used.delete("--bar-w");
  expect([...used].filter((v) => !defined.has(v))).toEqual([]);
});

test("D5 Glass effect", async ({ context }) => {
  const page = await withYoga(context);
  const seen = new Set<string>(), wrong: string[] = [];
  await everywhere(page, async (where) => {
    const all = await page.evaluate(() => [...document.querySelectorAll("*")].filter((e) => getComputedStyle(e).backdropFilter !== "none").map((e) => [e.className, e.matches(".sidebar, .toolbar, .pop, .toast, .dialog")] as [string, boolean]));
    for (const [c, ok] of all) (seen.add(c.split(" ")[0]), ok || wrong.push(`${where}: ${c}`));
  });
  expect(wrong).toEqual([]);
  expect([...seen].sort()).toEqual(["dialog", "pop", "sidebar", "toast", "toolbar"]);
});

test("D6 Less motion", async ({ context }) => {
  const page = await withYoga(context);
  const record = async () => {
    const found = new Set<string>();
    await everywhere(page, async (where) => {
      const moving = await page.evaluate(() => document.getAnimations().flatMap((a) => (a.effect as KeyframeEffect).getKeyframes().flatMap((k) => Object.keys(k).filter((p) => /transform|translate|scale|rotate|^(top|left|right|bottom|width|height|margin|inset)/.test(p) && k[p] !== "none"))));
      moving.forEach((m) => found.add(`${where}: ${m}`));
    });
    return [...found];
  };
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await record()).toEqual([]);
  // The styles have no motion outside the block that asks first.
  const css = readFileSync(join(root, "src/design/styles.css"), "utf8");
  const outside = css.slice(0, css.indexOf("@media (prefers-reduced-motion"));
  expect(outside).not.toMatch(/animation|transition|scroll-behavior/);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector("[data-hours]") ?? document.body).scrollBehavior)).toBe("auto");
});

/** True when the thing in focus looks different from how it looks without focus. */
const focusSeen = (page: Page) => page.evaluate(() => {
  const el = document.activeElement as HTMLElement;
  if (!el || el === document.body) return "nothing in focus";
  const strong = (e: Element) => { const s = getComputedStyle(e); return (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 1.5) || (e.matches(".tiptap") && s.boxShadow !== "none"); };
  const r = el.getBoundingClientRect();
  const on = r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && r.width > 0;
  return (strong(el) || strong(el.parentElement!)) && on ? "" : `${el.tagName} ${el.getAttribute("aria-label") ?? el.textContent!.slice(0, 30)}${on ? "" : " (off screen)"}`;
});

test("D7 Keyboard only", async ({ context }) => {
  test.setTimeout(60_000);
  const page = await sample(context, "#/week/2027-01-06");
  const key = (k: string) => page.keyboard.press(k);
  const tabTo = async (name: RegExp, role?: string) => {
    for (let k = 0; k < 150; k++) {
      await key("Tab");
      const seen = await focusSeen(page);
      // After the last stop, focus leaves the page once before it starts again at the top.
      if (seen === "nothing in focus") continue;
      expect(seen).toBe("");
      const at = await page.evaluate(() => { const e = document.activeElement as HTMLInputElement; return [e.getAttribute("aria-label") ?? e.labels?.[0]?.textContent ?? e.textContent ?? "", e.type ?? e.tagName]; });
      if (name.test(at[0]) && (!role || role === at[1])) return;
    }
    throw new Error(`Tab never reached ${name}`);
  };
  // Create.
  await key("n");
  await page.keyboard.type("Practise scales");
  await key("Enter");
  const made = (await items(page)).at(-1)!;
  expect(made).toMatchObject({ title: "Practise scales", date: null });
  // Open, schedule and edit.
  await tabTo(/^Practise scales/);
  await key("Enter");
  await tabTo(/^Title$/);
  await key("End");
  await page.keyboard.type(" slowly");
  await tabTo(/^Date$/);
  await page.keyboard.type("01082027");
  await tabTo(/^Time$/);
  await page.keyboard.type("0615PM");
  await page.waitForTimeout(400);
  expect(await item(page, made.id)).toMatchObject({ title: "Practise scales slowly", date: "2027-01-08", start: 1095 });
  // Complete, then delete.
  await tabTo(/^Mark Done$/);
  await key("Enter");
  expect((await item(page, made.id)).done).toBe(true);
  await tabTo(/^Delete Task$/);
  await key("Enter");
  expect((await item(page, made.id)).deleted).toBe(true);
  // Every stop on every screen shows where the focus is.
  for (const [name, hash] of SCREENS) {
    await goTo(page, hash);
    await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
    for (let k = 0; k < 45; k++) {
      await key("Tab");
      const seen = await focusSeen(page);
      if (seen === "nothing in focus") break;
      expect(seen, name).toBe("");
    }
  }
});

test("D8 Not colour alone", async ({ context }) => {
  const page = await sample(context, "#/day/2027-01-06");
  // Done: a tick and a line through the title. Overdue: a heading and the day.
  const doneRow = page.locator('[data-row="plants"]');
  await expect(doneRow.getByRole("checkbox")).toBeChecked();
  expect(await doneRow.locator("b").evaluate((e) => getComputedStyle(e).textDecorationLine)).toBe("line-through");
  expect(await doneRow.getByRole("checkbox").evaluate((e) => getComputedStyle(e, "::after").borderBottomWidth)).not.toBe("0px");
  await expect(page.getByRole("region", { name: "Overdue" })).toContainText("Overdue");
  await expect(page.locator('[data-row="phone"]')).toContainText("Yesterday");
  // Every task row and roomy block names its goal, and every block does for a screen reader.
  for (const r of await page.locator("[data-row]").all()) await expect(r).toContainText(/Launch portfolio app|Pass statistics|Climb a V5|No goal/);
  await goTo(page, "#/week/2027-01-06");
  for (const b of await page.locator("[data-block]").all()) await expect(b.getByRole("link")).toHaveAccessibleName(/(Launch portfolio app|Pass statistics|Climb a V5|No goal)/);
  expect(await block(page, "ex").locator(".ttl").evaluate((e) => getComputedStyle(e).textDecorationLine)).toBe("line-through");
  // A task has a tick circle and an event doesn't.
  await expect(block(page, "bug").getByRole("checkbox")).toBeVisible();
  await expect(block(page, "work").getByRole("checkbox")).toHaveCount(0);
  // Now is a line with a time beside it. Today is larger, spelled out and marked.
  await expect(page.locator(".hour.now")).toHaveText("12:40");
  await expect(page.locator('.day-head[aria-current="date"]')).toHaveText(/Wednesday/);
  // The chosen view has a raised pill, and a filter shows how many are on.
  const chosen = page.getByRole("navigation", { name: "Calendar view" }).locator("[aria-current=page]");
  await expect(chosen).toHaveText("Week");
  expect(await chosen.evaluate((e) => getComputedStyle(e).boxShadow)).not.toBe("none");
  await page.getByRole("button", { name: "Filter" }).click();
  await page.getByRole("dialog").getByLabel("Low", { exact: true }).check();
  await expect(page.getByRole("button", { name: "Filter, 1 on" })).toHaveText("1");
  await goTo(page, "#/goal/app");
  // This week's milestone says so, and the chosen colour has a ring and a name.
  await expect(page.getByRole("region", { name: "Milestones" })).toContainText("This week");
  const swatch = page.getByRole("button", { name: "Blue" });
  await expect(swatch).toHaveAttribute("aria-pressed", "true");
  expect(await swatch.evaluate((e) => getComputedStyle(e).boxShadow)).not.toBe("none");
  // Progress is also a number.
  await expect(page.getByRole("region", { name: "Progress" })).toContainText("1 of 3 done");
});

test("D9 Any size", async ({ context }) => {
  test.setTimeout(90_000);
  const page = await withYoga(context);
  const bad: string[] = [];
  const look = async (where: string) => {
    await page.waitForTimeout(120);
    const found = await page.evaluate(() => {
      const out: string[] = [];
      const seen: { r: DOMRect; t: string; n: Node }[] = [];
      const inside = (r: DOMRect, b: DOMRect, x: boolean, y: boolean) => (!x || (r.left >= b.left - 1.5 && r.right <= b.right + 1.5)) && (!y || (r.top >= b.top - 2.5 && r.bottom <= b.bottom + 2.5));
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const n = walk.currentNode, el = n.parentElement!, t = n.textContent!.trim();
        if (!t || !el.checkVisibility() || el.closest(".sr, script, style, option, .tiptap label")) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const r of range.getClientRects() as unknown as DOMRect[]) {
          if (r.width < 1) continue;
          let gone = false, cut = "";
          for (let p: HTMLElement | null = el; p; p = p.parentElement) {
            const s = getComputedStyle(p), b = p.getBoundingClientRect();
            const scrollY = /auto|scroll/.test(s.overflowY), scrollX = /auto|scroll/.test(s.overflowX) && p.scrollWidth > p.clientWidth + 1 && s.overflowX !== "hidden";
            if (scrollX && !scrollY) cut = "scrolls sideways";
            if (scrollY && (r.bottom > b.bottom - 1 || r.top < b.top + 1)) { gone = true; break; }
            if (/hidden|clip/.test(s.overflowX + s.overflowY) && p !== document.body && !scrollY && !inside(r, b, true, true)) cut = `cut by ${p.className || p.tagName}`;
          }
          if (gone) continue;
          if (!cut && (r.left < -1 || r.right > innerWidth + 1)) cut = "outside the window";
          if (!cut && (r.bottom > innerHeight + 1 || r.top < -1)) cut = "below the window";
          if (cut) { out.push(`"${t.slice(0, 30)}" ${cut}`); continue; }
          seen.push({ r, t, n });
        }
      }
      document.querySelectorAll<HTMLInputElement>("input:not([type=checkbox]), select, textarea").forEach((e) => {
        if (e.checkVisibility() && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 3)) out.push(`"${(e.value || e.placeholder).slice(0, 30)}" cut in its field`);
      });
      // Text on text. A pop-up covering the page is not an overlap, so only what is really on top counts.
      const top = seen.filter(({ r, n }) => { const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !e || e.contains(n) || n.parentElement!.contains(e) || !e.closest(".pop, .toast, .dialog, .scrim, .sidebar.over, .toolbar"); });
      for (let a = 0; a < top.length; a++) for (let b = a + 1; b < top.length; b++) {
        const A = top[a], B = top[b];
        if (A.n === B.n) continue;
        const w = Math.min(A.r.right, B.r.right) - Math.max(A.r.left, B.r.left), h = Math.min(A.r.bottom, B.r.bottom) - Math.max(A.r.top, B.r.top);
        if (w > 1.5 && h > 4) out.push(`"${A.t.slice(0, 24)}" overlaps "${B.t.slice(0, 24)}"`);
      }
      if (document.documentElement.scrollWidth > innerWidth) out.push("the window scrolls sideways");
      return [...new Set(out)];
    });
    bad.push(...found.map((f) => `${where}: ${f}`));
  };
  for (const [size, w, h, text] of [["small", 900, 640, 100], ["laptop", 1280, 800, 100], ["large", 1920, 1080, 100], ["laptop at 200% text", 1280, 800, 200]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate((t) => (document.documentElement.style.fontSize = `${t}%`), text);
    await page.waitForTimeout(150);
    for (const [n, hash] of [...SCREENS, ["event", "#/item/team"]] as [string, string][]) {
      await goTo(page, hash);
      await look(`${size}, ${n}`);
      if (n !== "month" && text === 200) {
        // Large text needs scrolling, so look further down too.
        await page.locator(".page, .day-body, [data-hours]").first().evaluate((e) => (e.scrollTop = 500));
        await look(`${size}, ${n} lower down`);
      }
      if (n === "week" && (await page.getByRole("button", { name: "Show Sidebar" }).isVisible())) {
        await page.getByRole("button", { name: "Show Sidebar" }).click();
        await look(`${size}, sidebar`);
        await page.getByRole("button", { name: "Hide Sidebar" }).click();
      }
    }
  }
  expect(bad).toEqual([]);
});

test("D10 Looks right", async ({ context }) => {
  test.setTimeout(60_000);
  const page = await sample(context);
  // Each screen was looked at and scored out of 10. The pictures that were scored are kept, so a change of look needs a new score.
  const scores = JSON.parse(readFileSync(join(import.meta.dirname, "screens/scores.json"), "utf8")) as Record<string, { score: number }>;
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    for (const [name, hash] of SCREENS) {
      await goTo(page, hash);
      await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
      await page.mouse.move(0, 799);
      expect.soft(scores[`${name}-${scheme}`]?.score ?? 0, `${name}, ${scheme}`).toBeGreaterThanOrEqual(9);
      await expect.soft(page).toHaveScreenshot([`${name}-${scheme}.png`], { maxDiffPixelRatio: 0.002, caret: "hide" });
    }
  }
});

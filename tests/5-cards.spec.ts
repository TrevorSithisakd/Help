import type { Item } from "../src/data/types";
import { block, expect, goTo, item, items, restart, row, sample, start, test } from "./helpers";

test("P1 Closed card", async ({ context }) => {
  const full: Partial<Item> = { notes: "<p>Some</p>", links: [{ id: "l", url: "https://example.com/", title: "Example" }], subtasks: [{ id: "s", title: "x", done: false }], repeat: { freq: "week", every: 1 } };
  const page = await sample(context, "#/week/2027-01-06", undefined, [
    { id: "big", title: "Roomy", date: "2027-01-06", start: 540, mins: 120, goal: "app", ...full },
    { id: "bare", title: "Plain", date: "2027-01-06", start: 720, mins: 120, goal: "climb" },
    { id: "tiny", title: "Short", date: "2027-01-05", start: 540, mins: 15, goal: "stats", ...full },
    { id: "loose", title: "Loose", goal: "app", ...full }, { id: "loose2", title: "Loose bare" },
    { id: "blank", title: "Blank notes", notes: "<p></p>" },
  ]);
  const icons = (l: import("@playwright/test").Locator) => l.locator("svg[aria-label]").evaluateAll((s) => s.map((x) => x.getAttribute("aria-label")));
  const big = block(page, "big");
  await expect(big).toContainText("Roomy");
  await expect(big).toContainText("9 to 11 am");
  await expect(big).toContainText("Launch portfolio app");
  await expect(big).toContainText("0/1");
  expect(await icons(big)).toEqual(["Has notes", "Has links", "Repeats"]);
  await expect(block(page, "bare")).toContainText("Climb a V5");
  await expect(block(page, "bare")).not.toContainText("/");
  expect(await icons(block(page, "bare"))).toEqual([]);
  await expect(block(page, "tiny")).toContainText("Short");
  await expect(block(page, "tiny")).toHaveClass(/g-purple/);
  expect(await icons(row(page, "loose"))).toEqual(["Has notes", "Has links", "Repeats"]);
  await expect(row(page, "loose")).toContainText("Launch portfolio app");
  expect(await icons(row(page, "loose2"))).toEqual([]);
  expect(await icons(row(page, "blank"))).toEqual([]);
});

test("P2 Opens as a page", async ({ context }) => {
  const many: Partial<Item>[] = Array.from({ length: 40 }, (_, k) => ({ id: `d${k}`, title: `Day task ${k}`, date: "2027-01-06", start: k === 30 ? 1260 : null }));
  many.push(...Array.from({ length: 40 }, (_, k) => ({ id: `u${k}`, title: `Loose task ${k}` })));
  many.forEach((i, k) => k !== 30 && k < 40 && (i.date = "2027-01-06"));
  const page = await sample(context, "#/week/2027-01-06", undefined, many.map((i) => (i.id === "d30" || !i.date ? i : { ...i, start: 60 + (Number(i.id!.slice(1)) % 20) * 60, mins: 20 })));
  const trip = async (box: string, open: import("@playwright/test").Locator, title: string) => {
    await open.scrollIntoViewIfNeeded();
    await page.locator(box).evaluate((e) => (e.scrollTop += 7));
    await page.waitForTimeout(80);
    const here = page.url();
    const top = await page.locator(box).evaluate((e) => e.scrollTop);
    expect(top).toBeGreaterThan(0);
    await open.click();
    await expect(page.getByLabel("Title", { exact: true })).toHaveValue(title);
    const url = page.url();
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page).toHaveURL(here);
    await expect.poll(() => page.locator(box).evaluate((e) => e.scrollTop)).toBe(top);
    return url;
  };
  const a = await trip("[data-hours]", block(page, "d30").getByRole("link"), "Day task 30");
  await trip(".sidebar", row(page, "u35").getByRole("link"), "Loose task 35");
  await goTo(page, "#/day/2027-01-06");
  const b = await trip(".day-list", row(page, "d30").getByRole("link"), "Day task 30");
  const c = await trip("[data-hours]", block(page, "d30").getByRole("link"), "Day task 30");
  expect(new Set([a, b, c]).size).toBe(1);
});

test("P3 Free text", async ({ context }) => {
  let page = await sample(context, "#/item/tutor");
  const notes = page.getByRole("textbox", { name: "Notes" });
  const tool = (name: string) => page.getByRole("group", { name: "Format notes" }).getByRole("button", { name, exact: true });
  await notes.click();
  await tool("Heading").click();
  await page.keyboard.type("Before the call");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Ask about ");
  await tool("Bold").click();
  await page.keyboard.type("extra time");
  await tool("Bold").click();
  await page.keyboard.type(" & the <rubric>");
  await page.keyboard.press("Enter");
  await tool("Bullets").click();
  await page.keyboard.type("First point");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Second point");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await tool("Checklist").click();
  await page.keyboard.type("Send it");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Wait");
  await notes.getByRole("checkbox").first().check();
  await notes.getByText("Wait", { exact: true }).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await tool("Link").click();
  await page.getByRole("textbox", { name: "Address" }).fill("example.com/rubric");
  await page.getByRole("button", { name: "Add Link" }).first().click();
  await page.waitForTimeout(400);
  const saved = (await item(page, "tutor")).notes;
  for (const part of [/<h2>Before the call<\/h2>/, /<strong>extra time<\/strong> &amp; the &lt;rubric&gt;/, /<ul><li><p>First point<\/p><\/li><li><p>Second point/, /data-checked="true"/, /data-checked="false"/, /<a [^>]*href="https:\/\/example.com\/rubric"/]) expect(saved).toMatch(part);
  // The editor adds a marker to an empty last line, which is not part of the text.
  const look = async () => (await page.locator(".tiptap").innerHTML()).replace(/ class="ProseMirror[^"]*"/g, "");
  const before = await look();
  page = await restart(page, "#/item/tutor");
  await page.locator(".tiptap h2").waitFor();
  expect((await item(page, "tutor")).notes).toBe(saved);
  expect(await look()).toBe(before);
});

test("P4 Links", async ({ context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const page = await sample(context, "#/item/tutor");
  const links = page.getByRole("region", { name: "Links" });
  const paste = async (text: string) => {
    await page.evaluate((t) => navigator.clipboard.writeText(t), text);
    if (!(await links.getByPlaceholder("Paste an address").isVisible())) await links.getByRole("button", { name: "Add Link" }).click();
    await links.getByPlaceholder("Paste an address").fill("");
    await links.getByPlaceholder("Paste an address").press("Control+v");
  };
  await paste("https://www.example.com/course?week=2");
  await expect(links.getByRole("link")).toHaveAttribute("href", "https://www.example.com/course?week=2");
  await expect(links.getByRole("textbox", { name: "Link title" })).toHaveValue("example.com");
  await links.getByRole("textbox", { name: "Link title" }).fill("Course page");
  await page.waitForTimeout(400);
  expect((await item(page, "tutor")).links).toMatchObject([{ url: "https://www.example.com/course?week=2", title: "Course page" }]);
  for (const bad of ["javascript:alert(1)", " JaVaScRiPt:alert(1)", "data:text/html,<script>1</script>", "file:///C:/Windows/system.ini", "vbscript:x", "ms-settings:about", "java\nscript:alert(1)", "\\\\server\\share"]) {
    await paste(bad);
    await expect(links.getByRole("alert"), bad).toBeVisible();
    expect((await item(page, "tutor")).links, bad).toHaveLength(1);
    await links.getByPlaceholder("Paste an address").press("Escape");
  }
  await paste("tutor@example.com");
  expect((await item(page, "tutor")).links[1].url).toBe("mailto:tutor@example.com");
  // Unsafe addresses are refused inside notes too, typed or already in the text.
  await page.getByRole("group", { name: "Format notes" }).getByRole("button", { name: "Link" }).click();
  await page.getByRole("textbox", { name: "Address" }).fill("javascript:alert(1)");
  await page.getByRole("dialog").getByRole("button", { name: "Add Link" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  await page.evaluate(() => window.help.store.save([{ tbl: "items", id: "tutor", set: { notes: '<p><a href="javascript:alert(1)">x</a></p>' } }]));
  await goTo(page, "#/week/2027-01-06");
  await goTo(page, "#/item/tutor");
  await expect(page.locator('.tiptap a[href^="javascript"]')).toHaveCount(0);
});

test("P5 Goals on cards", async ({ context }) => {
  const page = await sample(context, "#/goal/climb");
  const n = (await items(page)).length;
  await page.getByLabel("Goal name").fill("Climb a V6");
  await page.getByRole("button", { name: "Pink" }).click();
  await page.waitForTimeout(400);
  const mine = ["core", "climb1", "climb2"];
  const see = async (cls: RegExp, name: string) => {
    await goTo(page, "#/week/2027-01-06");
    for (const id of mine) {
      await expect(block(page, id)).toHaveClass(cls);
      await expect(block(page, id).getByRole("link")).toHaveAccessibleName(new RegExp(name));
    }
    await expect(block(page, "climb1")).toContainText(name);
    await goTo(page, "#/day/2027-01-06");
    await expect(row(page, "climb1")).toContainText(name);
    await goTo(page, "#/month/2027-01-06");
    await expect(page.locator('[data-day="2027-01-09"] .month-item').first()).toHaveClass(cls);
    await goTo(page, "#/item/climb1");
    await expect(page.getByRole("region", { name: "Goal", exact: true })).toContainText(name);
    await expect(page.getByRole("region", { name: "Goal", exact: true })).toHaveClass(cls);
  };
  await see(/g-pink/, "Climb a V6");
  await goTo(page, "#/goal/climb");
  await page.getByRole("button", { name: "Delete Goal" }).click();
  await see(/g-none/, "No goal");
  expect(await items(page)).toHaveLength(n);
  for (const id of mine) expect(await item(page, id)).toMatchObject({ goal: null, deleted: false });
});

test("P6 Saves as you type", async ({ context }) => {
  let page = await sample(context, "#/item/tutor");
  await page.getByRole("textbox", { name: "Notes" }).click();
  await page.keyboard.type("Ask about the resit");
  await page.getByLabel("Title", { exact: true }).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" about the resit");
  await page.waitForTimeout(1000);
  await page.close();
  page = await start(context, "#/item/tutor");
  expect(await item(page, "tutor")).toMatchObject({ title: "Email tutor about the resit", notes: "<p>Ask about the resit</p>" });
  // Leaving the page straight after typing keeps the words too.
  await page.getByLabel("Title", { exact: true }).fill("Email the tutor now");
  await goTo(page, "#/week/2027-01-06");
  expect((await item(page, "tutor")).title).toBe("Email the tutor now");
});

test("P7 Event pages", async ({ context }) => {
  let page = await sample(context, "#/item/team");
  await expect(page.locator(".toolbar")).toContainText("Event");
  await page.getByRole("button", { name: "Choose Goal" }).click();
  await page.getByRole("button", { name: "Launch portfolio app" }).last().click();
  await page.getByRole("textbox", { name: "Notes" }).fill("Agenda first");
  await page.getByRole("button", { name: "Add Link" }).click();
  await page.getByPlaceholder("Paste an address").fill("example.com/agenda");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(400);
  page = await restart(page, "#/item/team");
  expect(await item(page, "team")).toMatchObject({ kind: "event", goal: "app", notes: "<p>Agenda first</p>", links: [{ url: "https://example.com/agenda" }] });
  await expect(page.getByRole("region", { name: "Goal", exact: true })).toContainText("README finished");
  for (const name of ["Goal", "Notes section", "Links"]) await expect(page.getByRole("region", { name, exact: true })).toBeVisible();
});

test("P8 Search", async ({ context }) => {
  const page = await sample(context);
  const find = async (q: string) => {
    await page.getByRole("searchbox").fill(q);
    return page.locator("[data-results] a b").allInnerTexts();
  };
  expect(await find("dentist")).toEqual(["Book dentist"]);
  expect(await find("reset database")).toEqual(["Finish project README"]);
  const goal = await find("portfolio");
  expect(goal[0]).toBe("Launch portfolio app");
  expect(goal).toContain("Fix login bug");
  expect(await find("zebra")).toEqual([]);
  await expect(page.getByText("Nothing matches “zebra”.")).toBeVisible();
  await find("reset database");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Finish project README");
});

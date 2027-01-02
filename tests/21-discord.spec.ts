import { readFileSync } from "node:fs";
import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./helpers";
// @ts-expect-error It has no types.
import { INVITE } from "./server.mjs";
import { edit, fakeDiscord, files, HOOK, joinWith, sync, title, turnOn, World } from "./world";

/** The real server posts to a stand-in for Discord. The screen's clock stands still in January 2027, and the server's doesn't. */
type Sent = { at: number; until: number; title: string; body: string };
const lists = (page: Page) => page.evaluate(() => (window as never as { lists: Sent[][] }).lists);
/** Discord is set up under Notifications, and the devices open on Sync. */
const go = (page: Page, part = "notifications") => page.evaluate((p) => void (location.hash = `#/settings/${p}`), part);
const box = (page: Page) => page.getByRole("form", { name: "Discord" });
async function connect(page: Page, hook = HOOK) {
  await box(page).getByRole("button", { name: "Connect" }).click();
  await box(page).getByLabel("Webhook URL").fill(hook);
  await box(page).getByRole("button", { name: "Connect" }).click();
}
const soon = (ms: number, title: string, more: Partial<Sent> = {}) => ({ at: Date.now() + ms, until: Date.now() + ms + 60_000, title, body: "In 10 min", ...more });
/** A planner on the server with a channel, and no screen. */
async function bare(w: World) {
  const code = (await w.talk("code")).out!;
  await w.talk("make", [code, INVITE]);
  expect(await w.talk("discord", [code, "connect", HOOK])).toEqual({ out: "" });
  return { code, hand: (list: object[], at = 0, id = "ab") => w.talk("remind", [code, at, id], JSON.stringify(list)), state: async () => JSON.parse((await w.talk("pull", [code, 0])).out!).discord };
}

test("V1 Connecting Discord hands over the reminders, and nothing before that", async ({ browser }) => {
  const w = new World(browser), discord = await fakeDiscord(w);
  await w.up();
  const pc = await w.device("pc", true), phone = await w.device("phone");
  await go(pc);
  await expect(box(pc)).toContainText("Turn on Sync Anywhere first");
  await expect(box(pc).getByRole("button")).toHaveCount(0);
  await go(pc, "sync");
  await joinWith(phone, await turnOn(pc));
  await go(pc);
  await go(phone);
  await edit(pc, "readme", { title: "Before Discord" });
  await sync(pc);
  expect(await lists(pc)).toEqual([]);
  // It says who can read them before it is turned on.
  await box(pc).getByRole("button", { name: "Connect" }).click();
  await expect(box(pc)).toContainText("can read the titles and times of your reminders");
  await box(pc).scrollIntoViewIfNeeded();
  await pc.screenshot({ path: "test-results/discord-pc.png" });
  await box(pc).getByRole("button", { name: "Cancel" }).click();
  // Notifications on this PC have their own switch, and Discord gets the reminders either way.
  await pc.getByRole("switch", { name: "Notifications on this PC" }).click();
  await expect(pc.getByText("Morning summary", { exact: true })).toHaveCount(0);
  await sync(pc);
  await sync(phone);
  await connect(pc);
  await expect(box(pc)).toContainText("Discord is connected");
  await expect(pc.getByText("Morning summary", { exact: true })).toBeVisible();
  expect(discord.posts.map((p) => p.content)).toEqual(["**Help is connected**\nYour morning summary and reminders will come here, also when your devices are off."]);
  await expect.poll(async () => (await lists(pc)).length).toBe(1);
  const [list] = await lists(pc);
  expect(list.length).toBeGreaterThan(30);
  expect(Object.keys(list[0]).sort()).toEqual(["at", "body", "title", "until"]);
  expect(list.find((r) => r.title.startsWith("Thursday:"))!.at).toBe(Date.parse("2027-01-07T08:00:00+11:00"));
  // The phone hears of it with its next round. Having the same planner, it has nothing to add.
  await sync(phone);
  await expect(box(phone)).toContainText("Discord is connected");
  expect(await lists(phone)).toEqual([]);
  // Only a change to what is announced is handed over, whichever device made it.
  await edit(phone, "readme", { notes: "Not announced" });
  await sync(phone);
  expect(await lists(phone)).toEqual([]);
  await edit(phone, "readme", { title: "Zebra", date: "2027-01-08", start: 600, alerts: [0] });
  await sync(phone);
  expect((await lists(phone)).at(-1)!.find((r) => r.title === "Zebra")).toMatchObject({ at: Date.parse("2027-01-08T10:00:00+11:00"), body: "Now, 10 to 11:30 am" });
  await box(phone).scrollIntoViewIfNeeded();
  await phone.screenshot({ path: "test-results/discord-phone.png" });
  await box(pc).getByRole("button", { name: "Send a Test" }).click();
  await expect(pc.getByRole("region", { name: "Message" })).toContainText("A test is in your Discord channel.");
  expect(discord.posts.at(-1)!.content).toContain("Discord reminders work");
  for (const p of [pc, phone]) {
    expect((await new AxeBuilder({ page: p as never }).analyze()).violations.map((v) => v.id)).toEqual([]);
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  // Disconnected on one device, neither hands over anything more.
  await box(pc).getByRole("button", { name: "Disconnect" }).click();
  await pc.getByRole("dialog").getByRole("button", { name: "Disconnect" }).click();
  await expect(box(pc).getByRole("button", { name: "Connect" })).toBeVisible();
  const before = (await lists(phone)).length;
  await edit(phone, "readme", { title: "Zebra again" });
  await sync(phone);
  expect(await lists(phone)).toHaveLength(before);
  await expect(box(phone).getByRole("button", { name: "Connect" })).toBeVisible();
  await w.end();
  discord.close();
});

test("V2 The server posts each reminder on time, keeps it locked until then, and drops it after", async ({ browser }) => {
  const w = new World(browser), discord = await fakeDiscord(w);
  await w.up();
  const { code, hand, state } = await bare(w);
  const first = soon(2500, "Giraffe *bold* @everyone", { body: "See https://example.com/a_b_c" }), second = soon(4000, "Walrus");
  expect(await hand([second, first, soon(-60_000, "Long gone"), soon(3_600_000, "Much later")])).toEqual({ out: "" });
  expect(await state()).toEqual({ state: "ok", list: "ab" });
  // Nothing can be read in what the server keeps.
  const kept = () => Buffer.concat(files(w.folder).map((f) => readFileSync(f))).toString("latin1");
  for (const word of ["Giraffe", "Walrus", "Much later", "123456789012345678", "aB-_aB-_"]) expect(kept().includes(word), word).toBe(false);
  // No device is there, and the server was restarted meanwhile.
  await w.down();
  await w.up();
  await expect.poll(() => discord.posts.length, { timeout: 12_000 }).toBe(3);
  const [, a, b] = discord.posts;
  expect(a).toMatchObject({ content: "**Giraffe \\*bold\\* @everyone**\nSee https://example.com/a_b_c", allowed_mentions: { parse: [] }, flags: 4, url: expect.stringContaining("/webhooks/123456789012345678/aB-_") });
  expect(b.content).toBe("**Walrus**\nIn 10 min");
  expect(a.at).toBeGreaterThanOrEqual(first.at);
  expect(b.at).toBeGreaterThanOrEqual(second.at);
  // A newer list takes the place of the old one, and what was sent doesn't come again.
  expect(await hand([first, second, soon(1500, "Otter")], 0, "cd")).toEqual({ out: "" });
  await expect.poll(() => discord.posts.length, { timeout: 8000 }).toBe(4);
  expect(discord.posts[3].content).toContain("Otter");
  // A device that missed the newest change is told to look first. Once it is turned off, nothing more is sent.
  await w.talk("push", [code], "{}");
  expect(await hand([soon(1000, "Stale")])).toEqual({ bad: "behind" });
  expect(await hand([soon(1500, "Too late")], 1)).toEqual({ out: "" });
  await w.talk("discord", [code, "off"]);
  expect(await state()).toBe(null);
  expect(await hand([soon(1000, "No channel")], 1)).toEqual({ bad: "no channel" });
  await new Promise((ok) => setTimeout(ok, 2500));
  expect(discord.posts).toHaveLength(4);
  await w.end();
  discord.close();
});

test("V3 Trouble with Discord is told apart, and a deleted webhook is said clearly", async ({ browser }) => {
  const w = new World(browser), discord = await fakeDiscord(w);
  await w.up();
  const pc = await w.device("pc", true), code = (await turnOn(pc)).replace(/ /g, "");
  const alert = box(pc).getByRole("alert");
  await go(pc);
  await box(pc).getByRole("button", { name: "Connect" }).click();
  const tryIt = async (hook: string, says: string) => {
    await box(pc).getByLabel("Webhook URL").fill(hook);
    await box(pc).getByRole("button", { name: "Connect" }).click();
    await expect(alert).toContainText(says);
  };
  // Only Discord's own addresses are ever called.
  for (const wrong of ["hello", HOOK.replace("discord.com", "discord.com.example.org"), HOOK.replace("https", "http"), "https://discord.com/api/webhooks/1/short", HOOK.replace("/api", "/x/../api")]) await tryIt(wrong, "didn’t accept that webhook URL");
  discord.answer = () => [404, { message: "Unknown Webhook", code: 10015 }];
  await tryIt(HOOK, "didn’t accept that webhook URL");
  // Something in between that answers with a page of its own doesn't mean that the webhook is gone.
  for (const busy of [[429, "<html>error 1015</html>", { "Retry-After": "1" }], [404, "<html>"], [500, {}]] as [number, string][]) {
    discord.answer = () => busy;
    await tryIt(HOOK, "Discord didn’t answer");
  }
  expect(discord.posts).toEqual([]);
  discord.answer = () => [200, {}];
  await box(pc).getByRole("button", { name: "Connect" }).click();
  await expect(box(pc)).toContainText("Discord is connected");
  // Deleted later on, which the server finds out when it sends.
  discord.answer = () => [404, { message: "Unknown Webhook", code: 10015 }];
  const at = JSON.parse((await w.talk("pull", [code, 0])).out!).last;
  expect(await w.talk("remind", [code, at, "ab"], JSON.stringify([soon(300, "Lost")]))).toEqual({ out: "" });
  await expect.poll(async () => JSON.parse((await w.talk("pull", [code, 0])).out!).discord, { timeout: 8000 }).toEqual({ state: "gone", list: null });
  await sync(pc);
  await expect(pc.getByRole("region", { name: "Message" })).toContainText("Discord reminders have stopped");
  await expect(box(pc)).toContainText("The channel’s webhook was deleted");
  expect(await title(pc, "readme")).toBeTruthy();
  discord.answer = () => [200, {}];
  await connect(pc);
  await expect(box(pc)).toContainText("Discord is connected");
  // Sync goes on as before when the server can't take the list.
  await go(pc, "sync");
  await expect(pc.getByText("Changes go across on any network.")).toBeVisible();
  await w.end();
  discord.close();
});

test("V4 A reminder that Discord can't take yet is tried again, and one it never will doesn't hold up the rest", async ({ browser }) => {
  test.setTimeout(75_000);
  const w = new World(browser), discord = await fakeDiscord(w);
  await w.up();
  const { hand } = await bare(w);
  let n = 0;
  // The first is refused for good. The second has to wait once.
  discord.answer = () => (++n === 1 ? [400, { code: 50035 }] : n === 2 ? [429, { retry_after: 1 }] : [200, {}]);
  const list = [soon(500, "Refused"), soon(600, "Waits")];
  await hand(list);
  await expect.poll(() => n, { timeout: 8000 }).toBe(2);
  // A new list from a device doesn't lose the one that is still waiting.
  expect(await hand([soon(3_600_000, "Much later")], 0, "cd")).toEqual({ out: "" });
  await expect.poll(() => discord.posts.length, { timeout: 45_000 }).toBe(2);
  expect(discord.posts[1].content).toContain("Waits");
  expect(discord.posts[1].at - list[1].at).toBeGreaterThan(9000);
  await w.end();
  discord.close();
});

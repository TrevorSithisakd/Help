import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { COLUMNS } from "./data/schema";
import { store } from "./data/store";
import type { Change } from "./data/types";
import { native, phone } from "./desktop";
import { tidy } from "./link";
import { plan, sendReminders } from "./remind";
import { getUi, setUi, toast } from "./ui";

type Channel = { state: "ok" | "gone"; list: string | null };
/** Syncing away from home, through the app's own server. The real one is src-tauri/src/relay.rs, which locks everything before it leaves. */
export type Relay = {
  /** False while the app has no server to use. */
  ready(): Promise<boolean>;
  /** A new recovery code, or a typed one checked and tidied. */
  code(typed?: string): Promise<string>;
  make(code: string, invite: string): Promise<void>;
  pull(code: string, after: number): Promise<{ parcels: { n: number; body: string | null }[]; more: boolean; last: number; count: number; /** The Discord channel, if one is connected, and the fingerprint of the reminders the server has */ discord?: Channel | null }>;
  push(code: string, body: string, upTo?: number): Promise<number>;
  erase(code: string): Promise<void>;
  /** Connects the channel with this webhook address, sends a test there, or forgets it. */
  discord(code: string, what: "connect" | "test" | "off", hook: string): Promise<void>;
  /** Hands over the coming reminders, worked out from everything up to parcel `at`. The server can read these. */
  remind(code: string, at: number, id: string, list: string): Promise<void>;
  live(code: string | null): Promise<void>;
  /** Calls back with the newest number on the server, or nothing when the live connection is lost. */
  on(news: (n: number | null) => void): Promise<void>;
  copy(name: string): Promise<void>;
};
const tauriRelay: Relay = {
  ready: () => invoke("relay_ready"),
  code: (code) => invoke("relay_code", { code }),
  make: (code, invite) => invoke("relay_make", { code, invite }),
  pull: (code, after) => invoke("relay_pull", { code, after }),
  push: (code, body, upTo) => invoke("relay_push", { code, body, upTo }),
  erase: (code) => invoke("relay_erase", { code }),
  discord: (code, what, hook) => invoke("relay_discord", { code, what, hook }),
  remind: (code, at, id, list) => invoke("relay_remind", { code, at, id, list }),
  live: (code) => invoke("relay_live", { code }),
  on: async (news) => void (await listen<number | null>("relay-news", ({ payload }) => news(payload))),
  copy: (name) => invoke("db_copy", { name }),
};
let relay: Relay | null = native ? tauriRelay : null;

/** Goes up when an older app couldn't understand the parcels any more. */
const VERSION = 1;
/** How many fields this app knows. Fields are only ever added, so an app that knows more understands everything from one that knows fewer. */
const FIELDS = Object.values(COLUMNS).reduce((n, t) => n + Object.keys(t).length, 0);
type Parcel = { v: number; fields: number; changes: Change[] };
/** "seen:" notes are forgotten when the app learns new fields, which makes it read everything again. */
const GOT = "seen:relay", SENT = "relay:sent", MOST = "relay:fields", CODE = "relay", REFUSED = "relay:off", DISCORD = "relay:discord";
const SECOND = 1000, MINUTE = 60 * SECOND, PARCEL = 1_000_000, TIDY_AT = 300;

let discord: Channel["state"] | null = null;
let code: string | null = null, got = 0, live = false, failures = 0, timer = 0;
const sent = { key: SENT, upTo: 0 };
const number = async (key: string) => Number((await store.note(key)) ?? 0);
type State = NonNullable<ReturnType<typeof getUi>["relay"]>["state"];
const show = (state: State, at = getUi().relay?.at ?? null) => setUi({ relay: { state, at, code, discord } });
export const relayCode = () => code;

const write = (changes: Change[]) => JSON.stringify({ v: VERSION, fields: FIELDS, changes } satisfies Parcel);
/** Splits a long list, so that a dropped connection doesn't lose much. */
function pieces(changes: Change[]) {
  const out: Change[][] = [];
  let size = PARCEL;
  for (const c of changes) {
    if (size >= PARCEL) (out.push([]), (size = 0));
    out.at(-1)!.push(c);
    size += c.value.length + 200;
  }
  return out;
}

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Remembers what the server said about the channel, so that Settings shows it without a connection too. */
async function heard(state: typeof discord) {
  if (state === discord) return;
  const lost = state === "gone" && discord === "ok";
  discord = state;
  await store.setNote(DISCORD, state);
  if (getUi().relay?.code) show(getUi().relay!.state);
  if (lost) toast("Discord reminders have stopped, because the webhook was deleted. You can connect again in Settings.");
}
/** Gives the server the coming reminders when they differ from what it has. Only once the person has connected Discord. */
async function handOver(mine: string, has: string | null) {
  const list = JSON.stringify(plan(true).map(({ at, until, title, body }) => ({ at: Date.parse(at), until: Date.parse(until), title, body })));
  const id = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(list)))].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (id !== has) await relay!.remind(mine, got, id, list);
}

/** One round: takes in what is new, then sends what the server is missing. */
async function round(mine: string): Promise<void> {
  const r = relay!;
  let count = 0, channel: Channel | null = null, most = await number(MOST);
  for (let more = true; more; ) {
    const page = await r.pull(mine, got);
    if (code !== mine) return;
    // The server has less than this device has seen, so it started over. It gets everything again.
    if (page.last < got) {
      got = sent.upTo = 0;
      continue;
    }
    for (const { n, body } of page.parcels) {
      const p = body === null ? null : (JSON.parse(body) as Parcel);
      if (p && p.v > VERSION) throw new Error("old");
      if (p && p.fields > most) await store.setNote(MOST, String((most = p.fields)));
      if (await store.receive(p?.changes ?? [], { key: GOT, value: String(n) }, sent)) tidy();
      if (code !== mine) return;
      got = n;
    }
    ({ more, count } = page);
    channel = page.discord ?? null;
  }
  const put = async (body: string, upTo?: number) => {
    const n = await r.push(mine, body, upTo);
    if (code !== mine) return;
    // Nobody else sent anything in between, so there is no need to read this one back.
    if (n === got + 1) await store.setNote(GOT, String((got = n)));
  };
  const { changes, upTo } = await store.changesFor("", sent.upTo);
  let full = false;
  try {
    for (const piece of pieces(changes)) await put(write(piece));
  } catch (e) {
    if (!(full = why(e) === "full")) throw e;
  }
  if (code !== mine) return;
  // After many small parcels, one with everything takes their place. An app that doesn't know all the fields would lose some, so it leaves this to another.
  if (full && FIELDS < most) throw new Error("old");
  if ((full || count > TIDY_AT) && FIELDS >= most) await put(write((await store.changesFor("", 0)).changes), got);
  if (upTo !== sent.upTo) await store.setNote(SENT, String((sent.upTo = upTo)));
  await heard(channel?.state ?? null);
  if (channel?.state !== "ok") return;
  try {
    await handOver(mine, channel.list);
  } catch (e) {
    // Another device sent something meanwhile. The reminders have to include that.
    if (why(e) === "behind" && code === mine) return round(mine);
    // Everything else got across, so syncing itself is fine. The next round tries this again.
    console.warn(why(e));
  }
}

/** One round without staying connected, for src/background.ts. Does nothing unless this was turned on. */
export async function syncOnce(r: Pick<Relay, "pull" | "push" | "remind"> = tauriRelay) {
  const mine = await store.note(CODE);
  if (!mine) return;
  relay = r as Relay;
  code = mine;
  [got, sent.upTo] = [await number(GOT), await number(SENT)];
  // Offline, or turned off elsewhere. The app deals with that when it is opened.
  await round(mine).catch((e) => console.warn(why(e)));
}

/** The phone looks for changes now and then while the app is closed, but only once this is on. */
const check = (on: boolean) => { if (native && phone) (window as never as { Phone: { check(on: boolean): void } }).Phone.check(on); };
let running: Promise<void> | null = null, again = false;
const later = (ms: number) => (clearTimeout(timer), (timer = window.setTimeout(() => void syncAnywhere(), ms)));
/** Syncs with the server now. Asking while it is busy makes it go once more afterwards. */
export function syncAnywhere(): Promise<void> {
  if (!code || !relay) return Promise.resolve();
  if (running) return (again = true), running;
  const mine = code;
  clearTimeout(timer);
  running = (async () => {
    do {
      again = false;
      try {
        await round(mine);
        if (code !== mine) return;
        failures = 0;
        show("ok", new Date().toISOString());
      } catch (e) {
        if (code !== mine) return;
        if (why(e) === "no planner") {
          await forget();
          return toast("Sync Anywhere was turned off on another device. Your planner is still here.");
        }
        failures++;
        again = false;
        show(why(e) === "old" ? "old" : "away");
      }
    } while (again);
  })().finally(() => {
    running = null;
    if (!code) return;
    if (code !== mine) return void syncAnywhere();
    // With a live connection the server says when something is new. Without one, this asks each minute.
    if (failures) later(Math.min(15 * SECOND * 2 ** (failures - 1), 5 * MINUTE));
    else if (store.newest > sent.upTo) later(SECOND);
    else if (!live) later(MINUTE);
  });
  return running;
}

async function begin(mine: string) {
  code = mine;
  [got, sent.upTo] = [await number(GOT), await number(SENT)];
  discord = (await store.note(DISCORD)) as typeof discord;
  show("away");
  check(true);
  await relay!.live(mine);
  await syncAnywhere();
}
async function keep(mine: string) {
  await Promise.all([store.setNote(CODE, mine), store.setNote(GOT, null), store.setNote(SENT, null), store.setNote(REFUSED, null), store.setNote(DISCORD, null)]);
  await begin(mine);
}
async function forget() {
  code = null;
  live = false;
  check(false);
  clearTimeout(timer);
  discord = null;
  await Promise.all([relay!.live(null), store.setNote(CODE, null), store.setNote(DISCORD, null)]);
  setUi({ relay: { state: "off", at: null, code: null, discord } });
}
/** A whole copy of the planner from before its first sync stays on the device. */
const COPY = "before-sync-anywhere";

/** Starts a new planner on the server. Returns the recovery code. */
export async function turnOn(invite: string) {
  const mine = await relay!.code();
  await relay!.copy(COPY);
  await relay!.make(mine, invite);
  await keep(mine);
  return mine;
}
/** Joins the planner that this recovery code belongs to. */
export async function join(typed: string) {
  const mine = await relay!.code(typed);
  await relay!.pull(mine, 999_999_999_999);
  await relay!.copy(COPY);
  await keep(mine);
}
let joining = false;
/** The paired phone or PC has it turned on, so this one joins by itself, unless the person turned it off here. */
export async function relayFromLink(theirs: string) {
  if (code || joining || !getUi().relay) return;
  joining = true;
  try {
    if ((await store.note(REFUSED)) === theirs) return;
    await join(theirs);
    toast("Sync Anywhere is on. Your devices now sync on any network.");
  } catch {
    // It tries again with the next message.
  } finally {
    joining = false;
  }
}
/** Turns it off here, or everywhere by erasing what the server holds. */
export async function turnOff(everywhere: boolean) {
  const mine = code;
  if (!mine) return;
  if (everywhere) await relay!.erase(mine);
  await store.setNote(REFUSED, mine);
  await forget();
}

/** Posts reminders to the Discord channel with this webhook address from now on. The other devices hear of it with their next round. */
export async function connectDiscord(hook: string) {
  await relay!.discord(code!, "connect", hook);
  await heard("ok");
  await syncAnywhere();
}
export async function disconnectDiscord() {
  await relay!.discord(code!, "off", "");
  await heard(null);
}
export async function testDiscord() {
  try {
    await relay!.discord(code!, "test", "");
  } catch (e) {
    // The next round says so, and Settings then offers to connect again.
    if (why(e) === "hook") await syncAnywhere();
    throw e;
  }
}

/** Starts when the app opens. */
export async function startRelay(r = relay) {
  relay = r;
  if (!relay || !(await relay.ready())) return;
  setUi({ relay: { state: "off", at: null, code: null, discord } });
  await relay.on((n) => {
    live = n !== null;
    if (live ? n! !== got || getUi().relay?.state !== "ok" : !failures) void (live ? syncAnywhere() : later(MINUTE));
  });
  store.subscribe(() => {
    if (code && !running && !store.saving && !failures && store.newest > sent.upTo) later(SECOND);
  });
  addEventListener("focus", () => void syncAnywhere());
  addEventListener("online", () => void syncAnywhere());
  // The server holds 30 days of reminders, so an app that stays open hands over new ones now and then.
  setInterval(() => discord === "ok" && void syncAnywhere(), 6 * 60 * MINUTE);
  // A phone in a pocket doesn't stay connected. What was just changed still goes out first.
  if (phone) document.addEventListener("visibilitychange", () => {
    if (!code) return;
    if (document.hidden) void syncAnywhere().then(() => (document.hidden ? relay!.live(null) : undefined));
    else void relay!.live(code).then(syncAnywhere);
  });
  // Android still has the app in memory, so it looks by itself. The phone waits for the answer.
  addEventListener("phone-check", () => void syncAnywhere().then(() => sendReminders()).finally(() => (window as never as { Phone: { checked(): void } }).Phone.checked()));
  const saved = await store.note(CODE);
  if (saved) await begin(saved);
}

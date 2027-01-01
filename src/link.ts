import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { addDueRepeats, keepToMaxActive } from "./data/actions";
import { store } from "./data/store";
import type { Change } from "./data/types";
import { native, phone } from "./desktop";
import { relayCode, relayFromLink } from "./relay";
import { getUi, setUi, toast } from "./ui";
import { goalName } from "./components/bits";

/** Carries messages between the two apps. The real one is src-tauri/src/link.rs. */
export type Wire = {
  wait(keys: string[]): Promise<void>;
  offer(): Promise<{ code: string; address: string | null }>;
  stopOffer(): Promise<void>;
  pair(code: string, address: string | null): Promise<{ address: string; key: string }>;
  ask(address: string, key: string, body: string): Promise<{ address: string; body: string }>;
  /** Phone only: what to do when the PC asks something, and when a PC has paired. */
  on(asked: (body: string) => Promise<string>, paired: (key: string) => Promise<void>): Promise<void>;
};
const tauriWire: Wire = {
  wait: (keys) => invoke("link_wait", { keys }),
  offer: () => invoke("link_offer"),
  stopOffer: () => invoke("link_stop_offer"),
  pair: (code, address) => invoke("link_pair", { code, address }),
  ask: (address, key, body) => invoke("link_ask", { address, key, body }),
  async on(asked, paired) {
    await listen<{ id: number; body: string }>("link-asked", ({ payload: { id, body } }) => void asked(body).then((b) => b, () => null).then((b) => invoke("link_answer", { id, body: b })));
    await listen<string>("link-paired", ({ payload }) => void paired(payload));
  },
};
let wire: Wire | null = native ? tauriWire : null;
export const canLink = () => !!wire;

/** Goes up when an older app couldn't understand the messages any more. */
const VERSION = 1;
type Message = { v: number; device: string; /** The last of your changes that I have */ since: number; changes?: Change[]; upTo?: number; /** The key for syncing anywhere, so turning it on here turns it on there too */ relay?: string };
type Paired = { key: string; address: string; device: string | null; at: string | null };
const SECOND = 1000, EVERY = 5 * SECOND, AWAY = 15 * SECOND;

let paired: Paired | null = null;
const show = (state: "ok" | "away" | "old") => setUi({ link: paired && { state, at: paired.at } });
const keep = (p: Paired | null) => ((paired = p), store.setNote("link", p && JSON.stringify(p)));
const seen = async (device: string) => Number((await store.note(`seen:${device}`)) ?? 0);

async function take(m: Message) {
  if (!m.changes || m.upTo === undefined) return;
  if (await store.receive(m.changes, { key: `seen:${m.device}`, value: String(m.upTo) })) tidy();
}
/** What has to be put right after another device's changes came in. */
export function tidy() {
  const moved = keepToMaxActive();
  if (moved.length) toast(`You had more than three active goals, so “${goalName(moved[0].id)}” moved to Later.`);
  addDueRepeats();
}
const read = (body: string): Message => {
  const m = JSON.parse(body) as Message;
  if (m.v !== VERSION) (show("old"), toast("Update Help on both your phone and your PC so they can sync."));
  if (m.v !== VERSION || !m.device || m.device === store.device) throw new Error("These two apps can’t sync");
  if (m.relay) void relayFromLink(m.relay);
  return m;
};
const write = (m: Omit<Message, "v" | "device">) => JSON.stringify({ v: VERSION, device: store.device, relay: relayCode() ?? undefined, ...m });

/** The phone's half: takes in what the PC sent and answers with what the PC is missing. */
export async function answer(body: string) {
  const m = read(body);
  await take(m);
  const mine = await store.changesFor(m.device, m.since);
  const reply = write({ since: await seen(m.device), ...mine });
  if (paired) {
    paired = { ...paired, device: m.device, at: new Date().toISOString() };
    show("ok");
  }
  return reply;
}
/** The PC's half: asks what is new, then sends what the phone is missing. */
export async function exchange(send: (body: string) => Promise<string>, device: string | null) {
  const theirs = read(await send(write({ since: device ? await seen(device) : 0 })));
  await take(theirs);
  const mine = await store.changesFor(theirs.device, theirs.since);
  if (mine.upTo > theirs.since) await take(read(await send(write({ since: await seen(theirs.device), ...mine }))));
  return theirs.device;
}

let running: Promise<void> | null = null, timer = 0;
const later = (ms: number) => (clearTimeout(timer), (timer = window.setTimeout(() => void syncNow(), ms)));
/** One round of syncing from the PC. Afterwards it sets the time for the next one. */
export function syncNow(): Promise<void> {
  if (phone || !paired || !wire) return Promise.resolve();
  return (running ??= round(paired).finally(() => (running = null)));
}
async function round(p: Paired) {
  clearTimeout(timer);
  let ok = true;
  try {
    let { address } = p;
    const device = await exchange(async (body) => {
      const r = await wire!.ask(address, p.key, body);
      address = r.address;
      return r.body;
    }, p.device);
    // Disconnected while this was running.
    if (paired?.key === p.key) {
      const at = new Date().toISOString();
      if (address !== p.address || device !== p.device || !p.at || Date.parse(at) - Date.parse(p.at) > 60 * SECOND) await keep({ ...p, address, device, at });
      else paired = { ...p, at: p.at };
      setUi({ link: { state: "ok", at } });
    }
  } catch {
    ok = false;
    if (paired && getUi().link?.state !== "old") show("away");
  }
  if (paired) later(ok ? EVERY : AWAY);
}

/** Starts the link when the app opens. */
export async function startLink(w = wire) {
  wire = w;
  if (!wire) return;
  const saved = await store.note("link");
  paired = saved ? JSON.parse(saved) : null;
  show("away");
  if (phone) {
    await wire.on(answer, async (key) => {
      await keep({ key, address: "", device: null, at: null });
      await wire!.wait([key]);
      setUi({ offer: null });
      paired!.at = new Date().toISOString();
      show("ok");
      toast("Your PC is connected");
    });
    await wire.wait(paired ? [paired.key] : []);
    return;
  }
  void syncNow();
  addEventListener("focus", () => void syncNow());
  // A change made here goes across about a second later instead of waiting for the next round.
  let at = store.version;
  store.subscribe(() => {
    if (store.version === at || !paired || running || store.saving) return;
    at = store.version;
    if (getUi().link?.state === "ok") later(SECOND);
  });
}

export async function connect(code: string, address: string | null) {
  const found = await wire!.pair(code, address);
  await keep({ ...found, device: null, at: null });
  await syncNow();
}
export async function disconnect() {
  await keep(null);
  setUi({ link: null });
  if (phone) await wire!.wait([]);
}
export const offer = async () => setUi({ offer: await wire!.offer() });
export const stopOffer = () => (setUi({ offer: null }), wire!.stopOffer());

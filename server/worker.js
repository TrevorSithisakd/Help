/**
 * Help's sync server. It passes locked changes between one person's devices and can't read them: the key never comes here.
 * The one thing it can read is what a person who connected Discord hands it: the titles and times of their coming reminders. It keeps them
 * encrypted, with a key that isn't in its database, posts each one to their channel on time, and then drops it.
 * Each planner is one Durable Object holding a numbered list of locked parcels. Devices ask for everything after the last number they have.
 *
 *   POST   /v1/<planner>          starts a planner. Needs an invite code.
 *   GET    /v1/<planner>?after=N  the parcels after N, oldest first, in pieces. "more" says to ask again.
 *   PUT    /v1/<planner>          adds a parcel. With ?upTo=N, it replaces everything up to N.
 *   DELETE /v1/<planner>          erases the planner.
 *   GET    /v1/<planner>/live     a WebSocket that says the newest number whenever it changes.
 *   PUT    /v1/<planner>/discord  connects a channel by its webhook address, once Discord has taken a first message.
 *   POST   /v1/<planner>/discord  sends a test there.
 *   DELETE /v1/<planner>/discord  forgets the channel and the reminders.
 *   PUT    /v1/<planner>/reminders?at=N&id=X  the coming reminders, worked out from everything up to parcel N. X is their fingerprint.
 */
import { DurableObject } from "cloudflare:workers";

const MB = 1024 * 1024;
const MOST_PARCEL = 16 * MB;
const MOST_ROW = 1.5 * MB; // a row of the database can't hold much more, so bigger parcels take several
const MOST_PLANNER = 50 * MB;
const PIECE = 4 * MB;
const MOST_LIVE = 20;
const MOST_REMINDERS = 300, MOST_LIST = 512 * 1024;
const SECOND = 1000, MINUTE = 60 * SECOND, DAY = 24 * 60 * MINUTE;
const PAGES = [undefined, "live", "discord", "reminders"];

const say = (status, body = {}) => Response.json(body, { status });
const sum = async (text) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
const same = async (a, b) => crypto.subtle.timingSafeEqual(await sum(a), await sum(b));
const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

export default {
  async fetch(request, env) {
    const [, v, planner, more] = new URL(request.url).pathname.split("/");
    if (v !== "v1" || !/^[0-9a-f]{32}$/.test(planner ?? "") || !PAGES.includes(more)) return say(404, { why: "no such page" });
    if (!/^Bearer [0-9a-f]{64}$/.test(request.headers.get("Authorization") ?? "")) return say(401, { why: "no key" });
    if (Number(request.headers.get("Content-Length") ?? 0) > MOST_PARCEL) return say(413, { why: "too big" });
    if (request.method === "POST" && !more) {
      // A short code could be guessed, so it is treated as not set.
      const codes = (env.INVITES ?? "").split(",").map((c) => c.trim()).filter((c) => c.length >= 10);
      const given = request.headers.get("X-Invite") ?? "";
      if (!(await Promise.all(codes.map((c) => same(c, given)))).some(Boolean)) return say(403, { why: "invite" });
    }
    return env.PLANNERS.get(env.PLANNERS.idFromName(planner)).fetch(request);
  },
};

export class Planner extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.turn = Promise.resolve();
    this.rest = 0; // when Discord may be asked again, after it couldn't take one
  }
  /** Everything about Discord happens one after another, because sending and unlocking take time and a new list may arrive meanwhile. */
  inTurn(go) {
    const mine = this.turn.then(go);
    this.turn = mine.catch(() => {});
    return mine;
  }
  owner() {
    const made = this.sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'planner'").toArray().length;
    return made ? this.sql.exec("SELECT owner FROM planner").toArray()[0]?.owner : undefined;
  }
  newest() {
    return this.sql.exec("SELECT last FROM planner").one().last;
  }
  tell() {
    const n = String(this.newest());
    for (const s of this.ctx.getWebSockets()) try { s.send(n); } catch {}
  }

  async fetch(request) {
    const url = new URL(request.url), who = hex(await sum(request.headers.get("Authorization"))), owner = this.owner();
    const page = url.pathname.split("/")[3];
    if (request.method === "POST" && !page) {
      if (owner) return owner === who ? say(200) : say(401, { why: "no key" });
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("CREATE TABLE planner (owner TEXT NOT NULL, last INTEGER NOT NULL)");
        this.sql.exec("CREATE TABLE parcels (n INTEGER, part INTEGER, body BLOB NOT NULL, PRIMARY KEY (n, part)) WITHOUT ROWID");
        this.sql.exec("INSERT INTO planner VALUES (?, 0)", who);
      });
      return say(201);
    }
    if (!owner) return say(404, { why: "no planner" });
    if (owner !== who) return say(401, { why: "no key" });

    if (page === "discord") return this.inTurn(() => this.discord(request));
    if (page === "reminders") return this.inTurn(() => this.reminders(request, url));
    if (page === "live") {
      if (request.headers.get("Upgrade") !== "websocket") return say(426, { why: "not a live connection" });
      const all = this.ctx.getWebSockets();
      if (all.length >= MOST_LIVE) all[0].close(1013, "too many");
      const [theirs, mine] = Object.values(new WebSocketPair());
      // The object sleeps between messages and the connection stays open.
      this.ctx.acceptWebSocket(mine);
      mine.send(String(this.newest()));
      return new Response(null, { status: 101, webSocket: theirs });
    }
    if (request.method === "GET") {
      const after = whole(url.searchParams.get("after")) ?? 0, out = [];
      let size = 0, more = false;
      for (const r of this.sql.exec("SELECT n, sum(length(body)) AS size FROM parcels WHERE n > ? GROUP BY n ORDER BY n", after).toArray()) {
        if (out.length && size + r.size > PIECE) { more = true; break; }
        size += r.size;
        const body = new Uint8Array(r.size);
        let at = 0;
        for (const p of this.sql.exec("SELECT body FROM parcels WHERE n = ? ORDER BY part", r.n)) (body.set(new Uint8Array(p.body), at), (at += p.body.byteLength));
        out.push({ n: r.n, body: base64(body) });
      }
      return say(200, { parcels: out, more, last: this.newest(), count: this.sql.exec("SELECT count(DISTINCT n) AS c FROM parcels").one().c, discord: this.channel() && { state: this.channel().state, list: this.channel().id } });
    }
    if (request.method === "PUT") {
      const body = await request.arrayBuffer(), upTo = whole(url.searchParams.get("upTo"));
      if (!body.byteLength || body.byteLength > MOST_PARCEL) return say(413, { why: "too big" });
      // Reading the body let other requests in, so everything from here on happens at once.
      if (this.owner() !== who) return say(404, { why: "no planner" });
      if (upTo === null && this.ctx.storage.sql.databaseSize + body.byteLength > MOST_PLANNER) return say(507, { why: "full" });
      if (upTo !== null && upTo > this.newest()) return say(409, { why: "ahead" });
      const n = this.ctx.storage.transactionSync(() => {
        if (upTo !== null) this.sql.exec("DELETE FROM parcels WHERE n <= ?", upTo);
        const n = this.sql.exec("UPDATE planner SET last = last + 1 RETURNING last").one().last;
        for (let part = 0; part * MOST_ROW < body.byteLength; part++) this.sql.exec("INSERT INTO parcels VALUES (?, ?, ?)", n, part, body.slice(part * MOST_ROW, (part + 1) * MOST_ROW));
        return n;
      });
      this.tell();
      return say(200, { n });
    }
    if (request.method === "DELETE") {
      for (const s of this.ctx.getWebSockets()) s.close(1000, "erased");
      // The reminders and their alarm go with it.
      await this.inTurn(() => this.ctx.storage.deleteAll());
      return say(200);
    }
    return say(405, { why: "not like that" });
  }

  /** The connected channel, or null. */
  channel() {
    const made = this.sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'discord'").toArray().length;
    return (made && this.sql.exec("SELECT * FROM discord").toArray()[0]) || null;
  }
  async discord(request) {
    if (!/^[0-9a-f]{64}$/.test(this.env.REMINDERS_KEY ?? "")) return say(503, { why: "not ready" });
    const old = this.channel();
    if (request.method === "DELETE") {
      if (old) this.sql.exec("DELETE FROM discord");
      await this.ctx.storage.deleteAlarm();
      return say(200);
    }
    if (request.method === "POST") {
      const hook = old && (await this.unlock(old.hook));
      if (!hook) return say(404, { why: "no channel" });
      const { how } = await this.post(hook, { title: "Discord reminders work", body: "Your summary and reminders will look like this." });
      if (how === "gone") this.lost();
      return how === "ok" ? say(200) : say(how === "gone" ? 422 : 502, { why: how === "gone" ? "hook" : "discord" });
    }
    if (request.method !== "PUT") return say(405, { why: "not like that" });
    // Only Discord's own addresses, and only these two parts of them are kept. So nobody can make the server call something else.
    const [, id, token] = (await request.text()).trim().match(/^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/(\d{5,25})\/([\w-]{20,200})\/?(?:\?.*)?$/) ?? [];
    if (!id) return say(422, { why: "hook" });
    const { how } = await this.post(`${id}/${token}`, { title: "Help is connected", body: "Your morning summary and reminders will come here, also when your devices are off." });
    if (how !== "ok") return say(how === "later" ? 502 : 422, { why: how === "later" ? "discord" : "hook" });
    const hook = await this.lock(`${id}/${token}`);
    if (!this.owner()) return say(404, { why: "no planner" });
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("CREATE TABLE IF NOT EXISTS discord (hook BLOB NOT NULL, state TEXT NOT NULL, id TEXT, list BLOB)");
      this.sql.exec("DELETE FROM discord");
      this.sql.exec("INSERT INTO discord VALUES (?, 'ok', NULL, NULL)", hook);
    });
    return say(200);
  }
  /** Takes the newest list. Whatever is due already stays until it has been sent. */
  async reminders(request, url) {
    if (request.method !== "PUT") return say(405, { why: "not like that" });
    const text = await request.text(), id = url.searchParams.get("id") ?? "", now = Date.now();
    if (text.length > MOST_LIST) return say(413, { why: "too big" });
    const given = read(text);
    if (!given || !/^[0-9a-f]{1,64}$/.test(id)) return say(400, { why: "not a list" });
    const c = this.channel();
    if (c?.state !== "ok") return say(404, { why: "no channel" });
    const due = (await this.list(c)).filter((r) => r.at <= now);
    const list = [...due, ...given.filter((r) => r.at > now && r.at < now + 40 * DAY)];
    const body = await this.lock(JSON.stringify(list));
    // A device that hasn't seen the newest changes would bring back what another one moved or finished.
    if (!this.owner() || whole(url.searchParams.get("at")) !== this.newest()) return say(409, { why: "behind" });
    this.sql.exec("UPDATE discord SET id = ?, list = ?", id, body);
    await this.wake(list);
    return say(200);
  }
  /** What is still to send. Empty when it can't be unlocked, and then a device hands it over again. */
  async list(c) {
    return (c?.list && read(await this.unlock(c.list))) || [];
  }
  async wake(list) {
    if (list.length) await this.ctx.storage.setAlarm(Math.max(this.rest, Math.min(...list.map((r) => r.at))));
    else await this.ctx.storage.deleteAlarm();
  }
  /** Discord says the channel's webhook was deleted. The reminders go too, and the app tells the person. */
  lost() {
    this.sql.exec("UPDATE discord SET state = 'gone', id = NULL, list = NULL");
  }
  alarm() {
    return this.inTurn(() => this.send());
  }
  async send() {
    const c = this.channel();
    if (c?.state !== "ok") return;
    const hook = await this.unlock(c.hook);
    if (!hook) return this.lost();
    let list = await this.list(c);
    for (const r of list.filter((r) => r.at <= Date.now()).sort((a, b) => a.at - b.at)) {
      const now = Date.now();
      // Late is fine for a while, such as when Discord was down. After that it would only confuse.
      if (now <= Math.max(r.until, r.at + 2 * MINUTE)) {
        const { how, after } = await this.post(hook, r);
        if (how === "gone") return this.lost();
        if (how === "later") {
          // Waits longer the later it gets.
          this.rest = now + Math.max(after, Math.min(Math.max((now - r.at) / 2, 10 * SECOND), 15 * MINUTE));
          break;
        }
      }
      // Saved after each one, so that a restart doesn't send them all again.
      list = list.filter((o) => o !== r);
      this.sql.exec("UPDATE discord SET list = ?", await this.lock(JSON.stringify(list)));
    }
    await this.wake(list);
  }
  /** Posts one message. "no" means that Discord will never take this one, and "later" that it may. */
  async post(hook, { title, body }) {
    let r;
    try {
      r = await fetch(`${this.env.DISCORD ?? "https://discord.com"}/api/v10/webhooks/${hook}?wait=true`, {
        method: "POST", headers: { "Content-Type": "application/json", "User-Agent": "planner-sync/1" }, signal: AbortSignal.timeout(10 * SECOND),
        // No mentions, whatever a title says, and no previews of links. 4 is SUPPRESS_EMBEDS.
        body: JSON.stringify({ content: `**${plain(title)}**\n${plain(body)}`.slice(0, 2000), allowed_mentions: { parse: [] }, flags: 4 }),
      });
      const said = await r.json().catch(() => null);
      if (r.ok) return { how: "ok" };
      // Only Discord itself knows that a webhook is gone. A page from something in between has no code.
      if ((r.status === 401 || r.status === 404) && said?.code) return { how: "gone" };
      if (r.status === 400) return { how: "no" };
      return { how: "later", after: (Number(r.headers.get("Retry-After") ?? said?.retry_after) || 0) * SECOND };
    } catch {
      return { how: "later", after: 0 };
    }
  }
  key() {
    return (this.made ??= crypto.subtle.importKey("raw", Uint8Array.from(this.env.REMINDERS_KEY.match(/../g), (h) => parseInt(h, 16)), "AES-GCM", false, ["encrypt", "decrypt"]));
  }
  async lock(text) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await this.key(), new TextEncoder().encode(text)));
    const all = new Uint8Array(12 + body.length);
    return (all.set(iv), all.set(body, 12), all.buffer);
  }
  async unlock(all) {
    try {
      return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12) }, await this.key(), all.slice(12)));
    } catch {
      return null;
    }
  }
  webSocketMessage() {}
  webSocketClose() {}
  webSocketError() {}
}

const whole = (s) => (s !== null && /^\d{1,15}$/.test(s) ? Number(s) : null);
function base64(bytes) {
  let s = "";
  for (let k = 0; k < bytes.length; k += 0x8000) s += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
  return btoa(s);
}
/** A list of reminders, or null if it isn't one. */
function read(text) {
  try {
    const list = JSON.parse(text);
    const good = Array.isArray(list) && list.length <= MOST_REMINDERS * 2 && list.every((r) => Number.isFinite(r.at) && Number.isFinite(r.until) && typeof r.title === "string" && typeof r.body === "string");
    return good ? list.map(({ at, until, title, body }) => ({ at, until, title, body })) : null;
  } catch {
    return null;
  }
}
/** Shows words as they were typed, where Discord would see bold text or a mention. Links stay links. */
const plain = (text) => text.split(/(https?:\/\/\S+)/).map((t, k) => (k % 2 ? t : t.replace(/[\\*_~`|<>[\]#]/g, "\\$&"))).join("");

/**
 * Help's sync server. It passes locked changes between one person's devices and can't read them: the key never comes here.
 * Each planner is one Durable Object holding a numbered list of locked parcels. Devices ask for everything after the last number they have.
 *
 *   POST   /v1/<planner>          starts a planner. Needs an invite code.
 *   GET    /v1/<planner>?after=N  the parcels after N, oldest first, in pieces. "more" says to ask again.
 *   PUT    /v1/<planner>          adds a parcel. With ?upTo=N, it replaces everything up to N.
 *   DELETE /v1/<planner>          erases the planner.
 *   GET    /v1/<planner>/live     a WebSocket that says the newest number whenever it changes.
 */
import { DurableObject } from "cloudflare:workers";

const MB = 1024 * 1024;
const MOST_PARCEL = 16 * MB;
const MOST_ROW = 1.5 * MB; // a row of the database can't hold much more, so bigger parcels take several
const MOST_PLANNER = 50 * MB;
const PIECE = 4 * MB;
const MOST_LIVE = 20;

const say = (status, body = {}) => Response.json(body, { status });
const sum = async (text) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
const same = async (a, b) => crypto.subtle.timingSafeEqual(await sum(a), await sum(b));
const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

export default {
  async fetch(request, env) {
    const [, v, planner, more] = new URL(request.url).pathname.split("/");
    if (v !== "v1" || !/^[0-9a-f]{32}$/.test(planner ?? "") || (more !== undefined && more !== "live")) return say(404, { why: "no such page" });
    if (!/^Bearer [0-9a-f]{64}$/.test(request.headers.get("Authorization") ?? "")) return say(401, { why: "no key" });
    if (Number(request.headers.get("Content-Length") ?? 0) > MOST_PARCEL) return say(413, { why: "too big" });
    if (request.method === "POST") {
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
    if (request.method === "POST") {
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

    if (url.pathname.endsWith("/live")) {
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
      return say(200, { parcels: out, more, last: this.newest(), count: this.sql.exec("SELECT count(DISTINCT n) AS c FROM parcels").one().c });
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
      await this.ctx.storage.deleteAll();
      return say(200);
    }
    return say(405, { why: "not like that" });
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

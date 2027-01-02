/** Tries the server that is really online, with a planner made for the test and erased afterwards. Needs SERVER and INVITE. */
import { randomBytes } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";

const { SERVER, INVITE } = process.env, planner = `${SERVER}/v1/${randomBytes(16).toString("hex")}`;
const key = { Authorization: `Bearer ${randomBytes(32).toString("hex")}` };
const ask = async (method, more = "", headers = {}, body) => { const r = await fetch(planner + more, { method, headers: { ...key, ...headers }, body }); return [r.status, await r.json().catch(() => null)]; };
let failed = 0;
const check = (name, ok, more) => { console.log(`${ok ? "ok" : "FAILED"}: ${name}`, ok ? "" : JSON.stringify(more)); if (!ok) failed++; };
// A new address takes a few minutes to work everywhere, and until then some requests miss it. So it has to answer many times in a row.
for (let good = 0, end = Date.now() + 300_000; good < 15 && Date.now() < end; ) {
  const r = await ask("GET").catch(() => [0]);
  good = r[0] === 404 && r[1]?.why === "no planner" ? good + 1 : 0;
  await wait(good ? 300 : 5000);
}
let r = await ask("POST", "", { "X-Invite": "not-a-real-code" });
check("a wrong invite code is refused", r[0] === 403, r);
r = await ask("POST", "", { "X-Invite": INVITE });
check("a planner is made", r[0] === 201, r);
r = await ask("GET", "", { Authorization: `Bearer ${"0".repeat(64)}` });
check("another key is refused", r[0] === 401, r);
r = await ask("PUT", "", {}, "locked");
check("a parcel is kept", r[1]?.n === 1, r);
r = await ask("PUT", "", {}, randomBytes(5_000_000));
check("a big parcel is kept", r[1]?.n === 2, r);
r = await ask("GET", "?after=0");
check("parcels come back", Buffer.from(r[1]?.parcels?.[0]?.body ?? "", "base64").toString() === "locked", r[0]);
// Discord itself says that there is no such webhook. So the server can reach it, and has its key.
for (let k = 0; k < 6; k++) {
  r = await ask("PUT", "/discord", {}, `https://discord.com/api/webhooks/123456789012345678/${"a".repeat(68)}`);
  if (r[0] === 422) break;
  await wait(8000);
}
check("Discord answers the server", r[0] === 422 && r[1]?.why === "hook", r);
r = await ask("PUT", "/reminders?at=2&id=ab", {}, "[]");
check("reminders are refused without a channel", r[0] === 404 && r[1]?.why === "no channel", r);
r = await ask("DELETE");
check("the planner is erased", r[0] === 200 && (await ask("GET"))[0] === 404, r);
process.exit(failed ? 1 : 0);

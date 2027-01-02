/** A real copy of the sync server on this machine, for the checks. It runs in the engine Cloudflare uses, and can be stopped and started. */
import { join } from "node:path";
import { Miniflare } from "miniflare";

export const INVITE = "sample-invite-1";
export function options(port, keepIn, more = {}) {
  return {
    port, host: "127.0.0.1", modules: true, scriptPath: join(import.meta.dirname, "../server/worker.js"), compatibilityDate: "2026-07-01",
    durableObjects: { PLANNERS: { className: "Planner", useSQLite: true } }, durableObjectsPersist: keepIn, bindings: { INVITES: `another-code-9, ${INVITE},short`, REMINDERS_KEY: "5a".repeat(32), ...more },
  };
}
export async function serve(port, keepIn = false, more = {}) {
  const server = new Miniflare(options(port, keepIn, more));
  await server.ready;
  return { url: `http://127.0.0.1:${port}`, stop: () => server.dispose() };
}

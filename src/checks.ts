/** Used only by the automated checks (npm run check). */
import { blankGoal, blankItem } from "./data/actions";
import { browserDriver } from "./data/browser";
import { SCHEMA } from "./data/schema";
import { replay, store, type Edit } from "./data/store";
import type { Change, Goal, Item } from "./data/types";

export { setUi } from "./ui";
export { answer, connect, disconnect, startLink, syncNow } from "./link";
export { asMarkdown, backupText, readBackup, restore, startBackups, tooOld } from "./backup";
export { syncAnywhere, startRelay } from "./relay";
export { startSettling } from "./settle";
export { watchForUpdates } from "./update";
export { store } from "./data/store";
export { parseQuick } from "./planner/quickadd";
export { typedLength, typedTime } from "./planner/typed";
export { answer as pressed, listFor, plan, sendTest, startReminders, takeAnswers } from "./remind";
export { search } from "./planner/select";
export { timesOf } from "./planner/history";

export async function seed(goals: Partial<Goal>[], items: Partial<Item>[]) {
  let n = 0;
  const edits: Edit[] = goals.map((g) => ({ tbl: "goals", id: g.id!, set: blankGoal({ status: "active", rank: n++, created: "2027-01-01T00:00:00Z", ...g }) }));
  for (const p of items) {
    const i = blankItem({ rank: n++, ...p });
    edits.push({ tbl: "items", id: i.id, set: i });
  }
  store.save(edits, { undo: false });
  await store.flush();
}
export async function log(): Promise<Change[]> {
  await store.flush();
  return (await driverOf().select("SELECT * FROM changes ORDER BY seq")) as unknown as Change[];
}
const driverOf = () => (store as unknown as { driver: Awaited<ReturnType<typeof browserDriver>> }).driver;
export async function dump() {
  await store.flush();
  return { items: await driverOf().select("SELECT * FROM items ORDER BY id"), goals: await driverOf().select("SELECT * FROM goals ORDER BY id"), settings: await driverOf().select("SELECT * FROM settings ORDER BY id"), answers: await driverOf().select("SELECT * FROM answers ORDER BY id") };
}
/** Replays the log into a brand new SQLite database and returns its records. */
export async function replayed() {
  const initSqlJs = (await import("sql.js")).default;
  const wasm = (await import("sql.js/dist/sql-wasm-browser.wasm?url")).default;
  const db = new (await initSqlJs({ locateFile: () => wasm })).Database();
  SCHEMA.forEach((s) => db.run(s));
  const select = async (sql: string) => {
    const st = db.prepare(sql);
    const rows = [];
    while (st.step()) rows.push(st.getAsObject());
    st.free();
    return rows;
  };
  await replay(await log(), { select: select as never, batch: async (all) => all.forEach((s) => db.run(s.sql, s.args)) });
  return { items: await select("SELECT * FROM items ORDER BY id"), goals: await select("SELECT * FROM goals ORDER BY id"), settings: await select("SELECT * FROM settings ORDER BY id"), answers: await select("SELECT * FROM answers ORDER BY id") };
}

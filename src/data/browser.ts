import initSqlJs, { type Database } from "sql.js";
import wasm from "sql.js/dist/sql-wasm-browser.wasm?url";
import { SCHEMA, type Driver, type Sql } from "./schema";

const DB = "help";
const idb = () =>
  new Promise<IDBDatabase>((ok, bad) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("file");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => bad(r.error);
  });

/** Real SQLite compiled for the browser, with its file kept in IndexedDB. */
export async function browserDriver(): Promise<Driver> {
  const [SQL, store] = await Promise.all([initSqlJs({ locateFile: () => wasm }), idb()]);
  const saved = await new Promise<Uint8Array | undefined>((ok, bad) => {
    const r = store.transaction("file").objectStore("file").get("db");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => bad(r.error);
  });
  const db: Database = new SQL.Database(saved);
  for (const s of SCHEMA) db.run(s);

  const write = () =>
    new Promise<void>((ok, bad) => {
      const t = store.transaction("file", "readwrite", { durability: "strict" });
      t.objectStore("file").put(db.export(), "db");
      t.oncomplete = () => ok();
      t.onerror = () => bad(t.error);
    });
  return {
    async select(sql, args = []) {
      const st = db.prepare(sql);
      try {
        st.bind(args);
        const rows: Record<string, Sql>[] = [];
        while (st.step()) rows.push(st.getAsObject() as Record<string, Sql>);
        return rows;
      } finally {
        st.free();
      }
    },
    async batch(statements) {
      db.run("BEGIN");
      const cache = new Map<string, ReturnType<Database["prepare"]>>();
      try {
        for (const { sql, args } of statements) {
          let st = cache.get(sql);
          if (!st) cache.set(sql, (st = db.prepare(sql)));
          st.run(args);
        }
        cache.forEach((s) => s.free());
        db.run("COMMIT");
      } catch (e) {
        cache.forEach((s) => s.free());
        db.run("ROLLBACK");
        throw e;
      }
      await write();
    },
  };
}

import { invoke } from "@tauri-apps/api/core";
import { SCHEMA, type Driver, type Sql } from "./schema";

/** The SQLite file in the app's data folder, opened by the Rust side. */
export async function desktopDriver(): Promise<Driver> {
  await invoke("db_batch", { statements: SCHEMA.map((sql) => ({ sql, args: [] })) });
  return {
    select: (sql, args = []) => invoke<Record<string, Sql>[]>("db_select", { sql, args }),
    batch: (statements) => invoke("db_batch", { statements }),
  };
}

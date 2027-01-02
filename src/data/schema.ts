import type { Answer, Goal, Item, Settings, Table } from "./types";

type Kind = "text" | "int" | "bool" | "json";
export const COLUMNS: { items: Record<Exclude<keyof Item, "id">, Kind>; goals: Record<Exclude<keyof Goal, "id">, Kind>; settings: Record<Exclude<keyof Settings, "id">, Kind>; answers: Record<Exclude<keyof Answer, "id">, Kind> } = {
  items: {
    kind: "text", title: "text", goal: "text", date: "text", end: "text", start: "int", mins: "int", done: "bool", doneAt: "text",
    energy: "text", importance: "text", alerts: "json", doneWhen: "text", notes: "text", rank: "int", repeat: "json", until: "text", skip: "json", next: "text", moved: "int", part: "text",
    subtasks: "json", links: "json", created: "text", deleted: "bool",
  },
  goals: {
    name: "text", colour: "text", measure: "text", due: "text", why: "text", hurdle: "text", plan: "text", keep: "text", small: "text", works: "int", doIt: "int", checker: "text", checkWhen: "text", status: "text", milestones: "json", rank: "int",
    created: "text", deleted: "bool",
  },
  settings: { name: "text", photo: "text", theme: "text", textSize: "text", notify: "bool", summary: "bool", morning: "int", alerts: "json", limit: "int", quiet: "bool", quietFrom: "int", quietTo: "int", daily: "bool", evening: "int", weekly: "bool", resetDay: "int", resetAt: "int", anywhere: "bool", keys: "text", startup: "bool", deleted: "bool" },
  answers: { kind: "text", date: "text", q: "text", key: "text", goal: "text", text: "text", deleted: "bool" },
};
export const TABLES = Object.keys(COLUMNS) as Table[];
const sqlType: Record<Kind, string> = { text: "TEXT", int: "REAL", bool: "INTEGER", json: "TEXT" };

export const SCHEMA = [
  ...TABLES.map((t) => `CREATE TABLE IF NOT EXISTS ${t} (id TEXT PRIMARY KEY, ${Object.entries(COLUMNS[t]).map(([c, k]) => `"${c}" ${sqlType[k]}`).join(", ")})`),
  `CREATE TABLE IF NOT EXISTS changes (seq INTEGER PRIMARY KEY, at TEXT NOT NULL, device TEXT NOT NULL, tbl TEXT NOT NULL, row TEXT NOT NULL, field TEXT NOT NULL, value TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS changes_field ON changes (row, tbl, field, seq)`,
  `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
];

/** Fields that suit one screen, so they never leave the device. */
const OWN: Partial<Record<Table, string[]>> = { settings: ["theme", "textSize", "notify", "anywhere", "keys", "startup"] };
export const travels = (tbl: string, field: string) => Object.hasOwn(COLUMNS, tbl) && Object.hasOwn(COLUMNS[tbl as Table], field) && !OWN[tbl as Table]?.includes(field);

/** Adds the columns that a planner saved by an older version doesn't have yet. */
export async function upgrade(db: Driver) {
  let grew = false;
  for (const t of TABLES) {
    const has = new Set((await db.select(`SELECT name FROM pragma_table_info('${t}')`)).map((r) => r.name));
    const missing = Object.entries(COLUMNS[t]).filter(([c]) => !has.has(c));
    grew ||= missing.length > 0;
    if (missing.length) await db.batch(missing.map(([c, k]) => ({ sql: `ALTER TABLE ${t} ADD COLUMN "${c}" ${sqlType[k]}`, args: [] })));
  }
  // Another device may already have sent values for the new columns, and they were left out. This asks it for everything again.
  if (grew) await db.batch([{ sql: "DELETE FROM meta WHERE key LIKE 'seen:%'", args: [] }]);
}

export type Sql = string | number | null;
const kindOf = (t: Table, f: string) => (COLUMNS[t] as Record<string, Kind>)[f];

export function toSql(t: Table, field: string, v: unknown): Sql {
  if (v === null || v === undefined) return null;
  const k = kindOf(t, field);
  return k === "json" ? JSON.stringify(v) : k === "bool" ? (v ? 1 : 0) : (v as Sql);
}
export function fromSql(t: Table, row: Record<string, Sql>): Record<string, unknown> {
  const out: Record<string, unknown> = { id: row.id };
  for (const [f, k] of Object.entries(COLUMNS[t])) {
    const v = row[f] ?? null;
    out[f] = v === null ? null : k === "json" ? JSON.parse(v as string) : k === "bool" ? v === 1 : v;
  }
  return out;
}
/** The statements that apply one logged change. Used by normal saves and by replay, so both always agree. */
export function applySql(c: { tbl: Table; row: string; field: string; value: string }): Statement[] {
  if (!kindOf(c.tbl, c.field)) throw new Error(`Unknown field ${c.tbl}.${c.field}`);
  return [
    { sql: `INSERT OR IGNORE INTO ${c.tbl} (id) VALUES (?)`, args: [c.row] },
    { sql: `UPDATE ${c.tbl} SET "${c.field}" = ? WHERE id = ?`, args: [toSql(c.tbl, c.field, JSON.parse(c.value)), c.row] },
  ];
}
export type Statement = { sql: string; args: Sql[] };
/** Where the SQLite file lives. The browser version is used for development and the automated checks. */
export interface Driver {
  select(sql: string, args?: Sql[]): Promise<Record<string, Sql>[]>;
  /** Runs every statement in one transaction. */
  batch(statements: Statement[]): Promise<void>;
}

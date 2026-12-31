import { useSyncExternalStore } from "react";
import { applySql, fromSql, TABLES, upgrade, type Driver, type Statement } from "./schema";
import type { Change, Goal, Item, Settings, Table, Tables } from "./types";

export type Edit = { [T in Table]: { tbl: T; id: string; set: Partial<Tables[T]> } }[Table];
type UndoStep = { edits: Edit[]; key: string; at: number; label: string };

export const newId = () => crypto.randomUUID();

/** Everything on screen reads from here. Every change goes through save(), the only place that writes. */
export class Store {
  items = new Map<string, Item>();
  goals = new Map<string, Goal>();
  settings = new Map<string, Settings>();
  version = 0;
  saving = false;
  failed: string | null = null;
  private seq = 0;
  private device = "";
  private listeners = new Set<() => void>();
  private undoStack: UndoStep[] = [];
  private queue: Statement[] = [];
  private running: Promise<void> | null = null;
  private pending = new Set<() => void>();

  constructor(private driver: Driver) {}

  async load() {
    await upgrade(this.driver);
    for (const t of TABLES) {
      const rows = (await this.driver.select(`SELECT * FROM ${t}`)).map((r) => fromSql(t, r));
      (this[t] as Map<string, unknown>) = new Map(rows.map((r) => [r.id as string, r]));
    }
    this.seq = Number((await this.driver.select("SELECT max(seq) AS n FROM changes"))[0]?.n ?? 0);
    const dev = await this.driver.select("SELECT value FROM meta WHERE key = 'device'");
    this.device = (dev[0]?.value as string) ?? newId();
    if (!dev.length) await this.driver.batch([{ sql: "INSERT INTO meta (key, value) VALUES ('device', ?)", args: [this.device] }]);
    this.emit();
  }

  /** Saves edits as one step: updates memory, logs each changed field, and writes both in one transaction. */
  save(edits: Edit[], opts: { undo?: string | false; merge?: string } = {}) {
    const inverse: Edit[] = [];
    const at = new Date().toISOString();
    let changed = false;
    for (const e of edits) {
      const map = this[e.tbl] as Map<string, Record<string, unknown>>;
      const before = map.get(e.id);
      const after: Record<string, unknown> = { ...before, id: e.id };
      const back: Record<string, unknown> = {};
      for (const [field, value] of Object.entries(e.set)) {
        if (field === "id" || (before && JSON.stringify(before[field]) === JSON.stringify(value))) continue;
        changed = true;
        after[field] = value;
        if (before) back[field] = before[field];
        const c: Change = { seq: ++this.seq, at, device: this.device, tbl: e.tbl, row: e.id, field, value: JSON.stringify(value ?? null) };
        this.queue.push(...applySql(c), {
          sql: "INSERT INTO changes (seq, at, device, tbl, row, field, value) VALUES (?,?,?,?,?,?,?)",
          args: [c.seq, c.at, c.device, c.tbl, c.row, c.field, c.value],
        });
      }
      if (!before) back.deleted = true;
      map.set(e.id, after);
      if (Object.keys(back).length) inverse.unshift({ tbl: e.tbl, id: e.id, set: back } as Edit);
    }
    if (!changed) return;
    if (opts.undo !== false) {
      const last = this.undoStack.at(-1);
      const now = Date.now();
      if (opts.merge && last?.key === opts.merge && now - last.at < 3000) last.at = now;
      else this.undoStack.push({ edits: inverse, key: opts.merge ?? "", at: now, label: opts.undo ?? "Change" });
      if (this.undoStack.length > 100) this.undoStack.shift();
    }
    this.emit();
    void this.flush();
  }

  undo() {
    this.settle();
    const step = this.undoStack.pop();
    if (step) this.save(step.edits, { undo: false });
    return step?.label ?? null;
  }

  /** Text fields wait a moment before saving. This lets them hand over what they hold when the app closes. */
  onSettle(fn: () => void) {
    this.pending.add(fn);
    return () => void this.pending.delete(fn);
  }
  settle() {
    [...this.pending].forEach((f) => f());
  }

  async flush() {
    // With nothing to write the loop below would finish before "running" is set, and never run again.
    if (!this.running && !this.queue.length) return;
    this.running ??= (async () => {
      this.saving = true;
      this.emit();
      while (this.queue.length) {
        const work = this.queue;
        this.queue = [];
        try {
          await this.driver.batch(work);
          this.failed = null;
        } catch (e) {
          this.queue = [...work, ...this.queue];
          this.failed = String(e);
          break;
        }
      }
      this.saving = false;
      this.running = null;
      this.emit();
    })();
    return this.running;
  }

  private emit() {
    this.version++;
    this.listeners.forEach((l) => l());
  }
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
}

/** Rebuilds records from a change log alone. */
export async function replay(log: Change[], into: Driver) {
  await into.batch(log.flatMap((c) => applySql(c)));
}

export let store: Store;
export const setStore = (s: Store) => (store = s);
export function useStore() {
  useSyncExternalStore(store.subscribe, () => store.version);
  return store;
}

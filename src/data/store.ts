import { useSyncExternalStore } from "react";
import { applySql, fromSql, TABLES, travels, upgrade, type Driver, type Statement } from "./schema";
import type { Answer, Change, Goal, Item, Settings, Table, Tables } from "./types";

export type Edit = { [T in Table]: { tbl: T; id: string; set: Partial<Tables[T]>; /** Made by the app itself, not by a person */ byApp?: boolean } }[Table];
type UndoStep = { edits: Edit[]; key: string; at: number; label: string };

/** The time given to things the app makes by itself, such as the next copy of a repeating task. Any change a person makes counts as later. */
const EARLIEST = new Date(0).toISOString();
/** Of two changes to the same field, the later one counts. Every device picks the same winner, whatever order they arrive in. */
const beats = (a: { at: string; device: string }, b?: { at: string; device: string }) => !b || a.at > b.at || (a.at === b.at && a.device > b.device);

export const newId = () => crypto.randomUUID();

/** Everything on screen reads from here. Every change goes through save(), the only place that writes. */
export class Store {
  items = new Map<string, Item>();
  goals = new Map<string, Goal>();
  settings = new Map<string, Settings>();
  answers = new Map<string, Answer>();
  version = 0;
  saving = false;
  failed: string | null = null;
  private seq = 0;
  device = "";
  /** The time on the newest change, from any device. New changes are always later, so a slow clock can't make an edit lose to what it replaced. */
  private last = 0;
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
    const newest = (await this.driver.select("SELECT max(seq) AS n, max(at) AS at FROM changes"))[0];
    this.seq = Number(newest?.n ?? 0);
    this.last = Date.parse(String(newest?.at)) || 0;
    const dev = await this.driver.select("SELECT value FROM meta WHERE key = 'device'");
    this.device = (dev[0]?.value as string) ?? newId();
    if (!dev.length) await this.driver.batch([{ sql: "INSERT INTO meta (key, value) VALUES ('device', ?)", args: [this.device] }]);
    this.emit();
  }

  /** Saves edits as one step: updates memory, logs each changed field, and writes both in one transaction. */
  save(edits: Edit[], opts: { undo?: string | false; merge?: string } = {}) {
    const inverse: Edit[] = [];
    const now = new Date(Math.max(Date.now(), this.last + 1)).toISOString();
    let changed = false;
    for (const e of edits) {
      const map = this[e.tbl] as Map<string, Record<string, unknown>>;
      const before = map.get(e.id);
      const after: Record<string, unknown> = { ...before, id: e.id };
      const back: Record<string, unknown> = {};
      const at = e.byApp ? EARLIEST : now;
      for (const [field, value] of Object.entries(e.set)) {
        if (field === "id" || (before && JSON.stringify(before[field]) === JSON.stringify(value))) continue;
        changed = true;
        after[field] = value;
        if (before) back[field] = before[field];
        const c: Change = { seq: ++this.seq, at, device: this.device, tbl: e.tbl, row: e.id, field, value: JSON.stringify(value ?? null) };
        this.write(c);
      }
      if (!before) back.deleted = true;
      map.set(e.id, after);
      if (Object.keys(back).length) inverse.unshift({ tbl: e.tbl, id: e.id, set: back } as Edit);
    }
    if (!changed) return;
    this.last = Date.parse(now);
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

  private write(c: Change) {
    this.queue.push(...applySql(c), {
      sql: "INSERT INTO changes (seq, at, device, tbl, row, field, value) VALUES (?,?,?,?,?,?,?)",
      args: [c.seq, c.at, c.device, c.tbl, c.row, c.field, c.value],
    });
  }

  /** A small note kept with the planner on this device only. */
  async note(key: string) {
    return ((await this.driver.select("SELECT value FROM meta WHERE key = ?", [key]))[0]?.value as string) ?? null;
  }
  setNote(key: string, value: string | null) {
    this.queue.push(value === null ? { sql: "DELETE FROM meta WHERE key = ?", args: [key] } : { sql: "INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", args: [key, value] });
    return this.flush();
  }

  /** What another device is missing: the newest change to each field it hasn't had, leaving out its own. */
  async changesFor(device: string, since: number): Promise<{ changes: Change[]; upTo: number }> {
    await this.flush();
    if (this.failed) throw new Error(this.failed);
    const upTo = this.seq;
    const rows = await this.driver.select("SELECT * FROM changes c WHERE seq > ? AND seq <= ? AND device <> ? AND NOT EXISTS (SELECT 1 FROM changes d WHERE d.row = c.row AND d.tbl = c.tbl AND d.field = c.field AND d.seq > c.seq) ORDER BY seq", [since, upTo, device]);
    return { changes: (rows as unknown as Change[]).filter((c) => travels(c.tbl, c.field)), upTo };
  }

  /** The number of the newest change here. */
  get newest() {
    return this.seq;
  }

  /**
   * Takes in another device's changes. Each one counts only if it is newer than what is here. The note is saved in the same step.
   * "sent" is how far this device's own changes have gone to the same place. If that is all of them, these don't need to go back either.
   */
  async receive(changes: Change[], note: { key: string; value: string }, sent?: { key: string; upTo: number }) {
    const mine = new Map<string, Change>();
    const wanted = changes.filter((c) => travels(c.tbl, c.field));
    const rows = JSON.stringify([...new Set(wanted.map((c) => c.row))]);
    // Anything typed while this reads the log has to be read too.
    for (let seen = -1; seen !== this.seq; ) {
      await this.flush();
      if (this.failed) throw new Error(this.failed);
      seen = this.seq;
      mine.clear();
      if (wanted.length) for (const r of (await this.driver.select("SELECT tbl, row, field, at, device FROM changes WHERE row IN (SELECT value FROM json_each(?)) ORDER BY seq", [rows])) as unknown as Change[]) mine.set(`${r.tbl} ${r.row} ${r.field}`, r);
    }
    let taken = 0;
    const allSent = sent?.upTo === this.seq;
    for (const c of wanted) {
      const key = `${c.tbl} ${c.row} ${c.field}`;
      if (!beats(c, mine.get(key))) continue;
      mine.set(key, c);
      const map = this[c.tbl] as Map<string, Record<string, unknown>>;
      map.set(c.row, { ...(map.get(c.row) ?? { id: c.row }), [c.field]: JSON.parse(c.value) });
      this.write({ ...c, seq: ++this.seq });
      this.last = Math.max(this.last, Date.parse(c.at) || 0);
      taken++;
    }
    this.queue.push({ sql: "INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", args: [note.key, note.value] });
    if (sent && allSent && taken) {
      sent.upTo = this.seq;
      this.queue.push({ sql: "INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", args: [sent.key, String(sent.upTo)] });
    }
    if (taken) this.emit();
    await this.flush();
    if (this.failed) throw new Error(this.failed);
    return taken;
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

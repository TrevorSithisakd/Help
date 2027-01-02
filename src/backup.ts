import { invoke } from "@tauri-apps/api/core";
import { blankGoal, blankItem, liveGoals } from "./data/actions";
import { COLUMNS } from "./data/schema";
import { store, type Edit } from "./data/store";
import type { Item, Table } from "./data/types";
import { native, phone } from "./desktop";
import { tidy } from "./link";
import { answersTo, said, wins } from "./planner/checkins";
import { COMPASS } from "./planner/compass";
import { addDays, duration, today, time, weekOf } from "./planner/dates";
import { dayOf } from "./planner/gps";
import { partName } from "./planner/select";
import { toast } from "./ui";

/** Where backups are kept. The real one is src-tauri/src/backup.rs, and on the phone MainActivity.kt saves a copy elsewhere. */
export type Shelf = {
  save(name: string, text: string, also: string | null): Promise<{ also: boolean }>;
  list(): Promise<string[]>;
  read(name: string): Promise<string>;
  forget(names: string[], also: string | null): Promise<void>;
  /** PC only: asks for a folder that gets a second copy of each backup. */
  folder(): Promise<string | null>;
  /** Asks where to save a file. False when the person cancels. */
  file(name: string, text: string): Promise<boolean>;
};
type Bridge = { save(name: string, text: string): void };
const tauriShelf: Shelf = {
  save: (name, text, also) => invoke("backup_save", { name, text, also }),
  list: () => invoke("backup_list"),
  read: (name) => invoke("backup_read", { name }),
  forget: (names, also) => invoke("backup_forget", { names, also }),
  folder: () => invoke("backup_folder"),
  file: (name, text) => !phone ? invoke("file_save", { name, text }) : new Promise((ok, no) => {
    addEventListener("phone-saved", (e) => { const r = (e as CustomEvent<string>).detail; r === "failed" ? no(new Error(r)) : ok(r === "ok"); }, { once: true });
    (window as never as { Phone: Bridge }).Phone.save(name, text);
  }),
};
let shelf: Shelf | null = native ? tauriShelf : null;
export const canBackUp = () => !!shelf;

/** Goes up when an older app couldn't read the file any more. New fields alone don't change it. */
const VERSION = 1;
type Row = Record<string, unknown> & { id: string };
type Backup = { app: "help-planner"; version: number; made: string } & Record<Table, Row[]>;
/** Settings that suit one screen stay as they are when a backup is restored. */
const OWN = ["theme", "textSize", "notify", "anywhere", "keys", "startup"];

export function backupText() {
  const rows = (t: Table) => [...(store[t] as Map<string, Row>).values()];
  return JSON.stringify({ app: "help-planner", version: VERSION, made: new Date().toISOString(), items: rows("items"), goals: rows("goals"), answers: rows("answers"), settings: rows("settings").map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !OWN.includes(k))) as Row) } satisfies Backup);
}

const LISTS = new Set(["skip", "subtasks", "links", "milestones"]);
function fits(t: Table, field: string, v: unknown) {
  const kind = (COLUMNS[t] as Record<string, string>)[field];
  if (v === null) return true;
  if (field === "photo") return typeof v === "string" && v.startsWith("data:image/");
  if (LISTS.has(field)) return Array.isArray(v) && (field !== "links" || v.every((l) => /^(https?:|mailto:)/i.test(l?.url)));
  return kind === "text" ? typeof v === "string" : kind === "int" ? Number.isFinite(v) : kind === "bool" ? typeof v === "boolean" : typeof v === "object";
}
/** Reads a backup. Throws "not a backup" or "newer" when it can't be used, before anything is changed. */
export function readBackup(text: string): Backup {
  let b: Backup;
  try { b = JSON.parse(text); } catch { throw new Error("not a backup"); }
  if (b?.app !== "help-planner" || !Number.isInteger(b.version)) throw new Error("not a backup");
  if (b.version > VERSION) throw new Error("newer");
  // A backup from before check-ins existed has none.
  b.answers ??= [];
  for (const t of ["items", "goals", "answers", "settings"] as const) {
    if (!Array.isArray(b[t])) throw new Error("not a backup");
    for (const r of b[t]) {
      if (typeof r?.id !== "string" || !r.id) throw new Error("not a backup");
      // A field this version doesn't know is left out, and so is one it can't use.
      for (const f of Object.keys(r)) if (f !== "id" && (!Object.hasOwn(COLUMNS[t], f) || OWN.includes(f) || (r[f] === null && LISTS.has(f)))) delete r[f];
      for (const f of Object.keys(r)) if (f !== "id" && !fits(t, f, r[f])) throw new Error("not a backup");
    }
  }
  return b;
}
export const countOf = (b: Backup) => ({ items: b.items.filter((i) => !i.deleted).length, goals: b.goals.filter((g) => !g.deleted).length });

/** Puts the planner back to how it was. These are ordinary changes, so they can be undone and they sync. What was made since is deleted. */
export async function restore(b: Backup) {
  store.settle();
  await keepNow("before-restore");
  const edits: Edit[] = [];
  for (const t of ["items", "goals", "answers", "settings"] as const) {
    const now = store[t] as Map<string, { deleted: boolean }>, there = new Set(b[t].map((r) => r.id));
    for (const { id, ...set } of b[t]) edits.push({ tbl: t, id, set: now.has(id) || t === "settings" || t === "answers" ? set : t === "items" ? { ...blankItem({ id }), ...set } : { ...blankGoal({ id }), ...set } } as Edit);
    if (t !== "settings") for (const [id, r] of now) if (!there.has(id) && !r.deleted) edits.push({ tbl: t, id, set: { deleted: true } } as Edit);
  }
  store.save(edits, { undo: "Restored" });
  tidy();
  await store.flush();
  if (store.failed) throw new Error(store.failed);
}

/** Names say when: "planner-2027-01-06" is that day's own, and one with a time was asked for or made before restoring. */
const DAILY = /^planner-(\d{4}-\d\d-\d\d)$/, ASKED = /^(planner|before-restore)-(\d{4}-\d\d-\d\d)-(\d\d)(\d\d)$/;
export type Kept = { name: string; day: string; mins: number | null; before: boolean };
export const kept = (names: string[]): Kept[] => names.flatMap((name): Kept[] => {
  const d = name.match(DAILY), a = name.match(ASKED);
  return d ? [{ name, day: d[1], mins: null, before: false }] : a ? [{ name, day: a[2], mins: Number(a[3]) * 60 + Number(a[4]), before: a[1] !== "planner" }] : [];
}).sort((a, b) => (a.day !== b.day ? (a.day < b.day ? 1 : -1) : (b.mins ?? -1) - (a.mins ?? -1)));
/** What can go: one a day is kept for a week, then the last of each week for four weeks, and the newest ten that were asked for. */
export function tooOld(names: string[], day = today()) {
  const all = kept(names), weekAgo = addDays(day, -7), monthAgo = addDays(weekAgo, -28), weeks = new Set<string>();
  const daily = all.filter((k) => k.mins === null).filter((k) => {
    if (k.day > weekAgo) return false;
    const w = weekOf(k.day);
    return k.day <= monthAgo || weeks.has(w) || !weeks.add(w);
  });
  return [...daily, ...all.filter((k) => k.mins !== null).slice(10)].map((k) => k.name);
}

const FOLDER = "backup:folder";
export const folder = () => store.note(FOLDER);
let warned = false;
async function put(name: string) {
  const also = await folder();
  await store.flush();
  const r = await shelf!.save(name, backupText(), also);
  if (!r.also && !warned) (warned = true, toast("The backup is on this PC, but your backup folder couldn’t be reached."));
  const old = tooOld(await shelf!.list());
  if (old.length) await shelf!.forget(old, also);
  dispatchEvent(new Event("backed-up"));
}
const stamp = () => { const d = new Date(); return `${today()}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`; };
export const keepNow = (kind: "planner" | "before-restore" = "planner") => put(`${kind}-${stamp()}`);
export const backups = async () => kept(await shelf!.list());
export const openBackup = async (name: string) => readBackup(await shelf!.read(name));

/** The day's own backup, made the first time the app is open that day. */
async function daily() {
  if (!shelf || (!store.items.size && !store.goals.size)) return;
  if (!(await shelf.list()).includes(`planner-${today()}`)) await put(`planner-${today()}`);
}
export function startBackups(s = shelf) {
  shelf = s;
  const go = () => void daily().catch(console.warn);
  go();
  setInterval(go, 10 * 60_000);
}
export async function chooseFolder() {
  const to = await shelf!.folder();
  if (!to) return;
  await store.setNote(FOLDER, to);
  warned = false;
  await keepNow();
}
export const forgetFolder = () => store.setNote(FOLDER, null);
export const saveCopy = () => shelf!.file(`help-backup-${today()}.json`, backupText());
export const exportText = () => shelf!.file(`help-planner-${today()}.md`, asMarkdown());

/** Notes as plain lines. */
function plain(html: string) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("li").forEach((l) => l.prepend("- "));
  doc.querySelectorAll("p, li, h1, h2, h3, blockquote, pre, br").forEach((e) => e.after("\n"));
  return doc.body.textContent!.split("\n").map((l) => l.trim()).filter(Boolean);
}
/** What was answered in check-ins, newest first. */
function checkLines() {
  const out: string[] = [], name = (g: string | null) => (g && store.goals.get(g)?.name) || "No goal", flat = (t: string) => t.replace(/\s*\n\s*/g, "; ");
  const won = wins(), compass = COMPASS.flatMap(([label, q, area]) => { const v = said("life", "", q, area); return v ? [`- ${label}: ${flat(v)}`] : []; });
  if (won.length) out.push("## Wins", "", ...won.map((w) => `- ${w.date}: ${flat(w.text)} (${name(w.goal)})`), "");
  const ASKED: ["week" | "quarter", string, [string, string][]][] = [
    ["week", "Weekly Reset, week of", [["light", "How it’s going"], ["worked", "What worked"], ["didnt", "What didn’t work"]]],
    ["quarter", "Quarterly Quests,", [["reached", "Reached its finish line"], ["reason", "What held it back"], ["true", "What is true now"], ["must", "What must be true in 90 days"]]],
  ];
  for (const [kind, title, asked] of ASKED) {
    const by = new Map<string, string[]>();
    for (const [q, label] of asked) for (const a of answersTo(kind, q)) by.set(a.date, [...(by.get(a.date) ?? []), `- ${label}${a.goal ? `, ${name(a.goal)}` : ""}: ${flat(a.text)}`]);
    for (const date of [...by.keys()].sort().reverse()) out.push(`## ${title} ${date}`, "", ...by.get(date)!, "");
  }
  if (compass.length) out.push("## Life Compass", "", ...compass, "");
  return out;
}
/** The whole planner as a file that any notes app can open. */
export function asMarkdown() {
  const out = [`# Planner, ${today()}`, ""];
  const line = (i: Item) => {
    const when = [i.date && (i.end ? `${i.date} to ${i.end}` : i.date), i.start !== null && `${time(i.start)} for ${duration(i.mins)}`, i.repeat && "repeats", partName(i)?.toLowerCase()].filter(Boolean).join(", ");
    out.push(`- ${i.kind === "task" ? `[${i.done ? "x" : " "}] ` : ""}${i.title || "Untitled"}${when ? ` (${when})` : ""}`);
    if (i.doneWhen) out.push(`  - Done when: ${i.doneWhen}`);
    for (const s of i.subtasks) out.push(`  - [${s.done ? "x" : " "}] ${s.title}`);
    for (const l of i.links) out.push(`  - ${l.title ? `${l.title}: ` : ""}${l.url}`);
    for (const n of plain(i.notes)) out.push(`  - ${n.replace(/^- /, "")}`);
  };
  const live = [...store.items.values()].filter((i) => !i.deleted).sort((a, b) => ((a.date ?? "9") + String(a.start ?? 0).padStart(4, "0") < (b.date ?? "9") + String(b.start ?? 0).padStart(4, "0") ? -1 : 1));
  for (const g of liveGoals()) {
    out.push(`## Goal: ${g.name || "Untitled"}`, "", `State: ${{ active: "Active", later: "Later", done: "Done" }[g.status]}${g.due ? `, due ${g.due}` : ""}`);
    if (g.measure) out.push(`Measured by: ${g.measure}`);
    if (g.why) out.push(`Why: ${g.why}`);
    if (g.hurdle || g.plan) out.push(`If ${g.hurdle || "something gets in the way"}, then ${g.plan || "…"}`);
    if (g.keep) out.push(`Won’t give up: ${g.keep}`);
    if (g.small) out.push(`On a bad day: ${g.small}`);
    if (g.works != null || g.doIt != null) out.push(`How sure: ${g.works ?? "?"}% it works, ${g.doIt ?? "?"}% it gets done`);
    if (g.checker || g.checkWhen) out.push(`Checked by: ${[g.checker, g.checkWhen].filter(Boolean).join(", ")}`);
    out.push("");
    for (const m of g.milestones) out.push(`- [${m.done ? "x" : " "}] Milestone: ${m.title}${dayOf(m) ? ` (${dayOf(m)})` : m.week ? ` (week of ${m.week})` : ""}`);
    live.filter((i) => i.goal === g.id).forEach(line);
    out.push("");
  }
  const rest = live.filter((i) => !i.goal || !store.goals.has(i.goal) || store.goals.get(i.goal)!.deleted);
  if (rest.length) (out.push("## No goal", ""), rest.forEach(line), out.push(""));
  out.push(...checkLines());
  return out.join("\n");
}

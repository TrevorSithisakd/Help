import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { store } from "../data/store";
import type { Goal, Item } from "../data/types";
import { bodyOf, partName } from "../planner/select";
import { goalSignal } from "../planner/signal";

/** Icon shapes from Lucide (ISC licence). */
const SHAPES: Record<string, ReactNode> = {
  left: <path d="m15 18-6-6 6-6" />,
  right: <path d="m9 18 6-6-6-6" />,
  down: <path d="m6 9 6 6 6-6" />,
  plus: <path d="M5 12h14M12 5v14" />,
  search: <><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></>,
  panel: <><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M9 3v18" /></>,
  filter: <path d="M3 6h18M7 12h10M10 18h4" />,
  bell: <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></>,
  sync: <><path d="M3 12a9 9 0 0 1 15-6.7L21 8" /><path d="M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16" /><path d="M8 16H3v5" /></>,
  box: <><rect x="2" y="3" width="20" height="5" rx="1" /><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4" /></>,
  gear: <><path d="M9.67 4.14a2.34 2.34 0 0 1 4.66 0 2.34 2.34 0 0 0 3.32 1.91 2.34 2.34 0 0 1 2.33 4.04 2.34 2.34 0 0 0 0 3.82 2.34 2.34 0 0 1-2.33 4.04 2.34 2.34 0 0 0-3.32 1.91 2.34 2.34 0 0 1-4.66 0 2.34 2.34 0 0 0-3.32-1.91 2.34 2.34 0 0 1-2.33-4.04 2.34 2.34 0 0 0 0-3.82 2.34 2.34 0 0 1 2.33-4.04 2.34 2.34 0 0 0 3.32-1.91" /><circle cx="12" cy="12" r="3" /></>,
  person: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  calendar: <><rect x="3" y="4" width="18" height="17" rx="2.5" /><path d="M3 10h18M8 2v4M16 2v4" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  trash: <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />,
  link: <><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></>,
  note: <path d="M4 6h16M4 12h16M4 18h10" />,
  repeat: <path d="m17 2 4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3" />,
  check: <path d="M20 6 9 17l-5-5" />,
  x: <path d="M18 6 6 18M6 6l12 12" />,
  min: <path d="M5 12h14" />,
  max: <rect x="5" y="5" width="14" height="14" rx="1" />,
  heading: <path d="M6 4v16M18 4v16M6 12h12" />,
  bold: <path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8" />,
  list: <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />,
  today: <path d="m3 6 1.5 1.5L7 5m-4 7 1.5 1.5L7 11m-4 7 1.5 1.5L7 17M11 6h10M11 12h10M11 18h10" />,
  "check-in": <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5" />,
  goal: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
  todo: <><circle cx="12" cy="12" r="9" /><path d="m9 12 2 2 4-4" /></>,
  open: <path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />,
};
export function Icon({ n, size = 16, label }: { n: string; size?: number; label?: string }) {
  return (
    <svg aria-hidden={label ? undefined : true} role={label ? "img" : undefined} aria-label={label} style={{ width: `${size / 16}rem`, height: `${size / 16}rem`, flex: "none" }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      {SHAPES[n]}
    </svg>
  );
}

export const goalClass = (id: string | null) => `g-${(id && store.goals.get(id)?.colour) || "none"}`;
export const goalName = (id: string | null) => (id && store.goals.get(id)?.name) || (id ? "Untitled goal" : "No goal");
export const titleOf = (i: Item) => i.title || (i.kind === "event" ? "New event" : "New task");

export function Extras({ i, goal = true }: { i: Item; goal?: boolean }) {
  const b = bodyOf(i), part = partName(i), done = b.subtasks.filter((s) => s.done).length;
  return (
    <>
      {goal && <span>{goalName(i.goal)}</span>}
      {part && <span>{part}</span>}
      {b.subtasks.length > 0 && <span aria-label={`${done} of ${b.subtasks.length} subtasks done`}>{done}/{b.subtasks.length}</span>}
      {b.notes.replace(/<[^>]*>/g, "").trim() && <Icon n="note" size={12} label="Has notes" />}
      {b.links.length > 0 && <Icon n="link" size={12} label="Has links" />}
      {i.repeat && <Icon n="repeat" size={12} label="Repeats" />}
    </>
  );
}

export function Pop({ close, children, label, pad, left }: { close: () => void; children: ReactNode; label: string; pad?: boolean; left?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    const away = (e: PointerEvent) => !ref.current?.parentElement?.contains(e.target as Node) && close();
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close();
      from?.focus();
    };
    addEventListener("pointerdown", away, true);
    addEventListener("keydown", key, true);
    const box = ref.current?.getBoundingClientRect();
    if (box && ref.current) {
      if (box.right > innerWidth - 8) ref.current.style.translate = `${innerWidth - 8 - box.right}px 0`;
      if (box.bottom > innerHeight - 8) ref.current.scrollIntoView({ block: "nearest" });
      if (box.left < 8) ref.current.style.translate = `${8 - box.left}px 0`;
    }
    return () => {
      removeEventListener("pointerdown", away, true);
      removeEventListener("keydown", key, true);
    };
  }, []);
  return (
    <div ref={ref} role="dialog" aria-label={label} className={`pop glass${pad ? " pad" : ""}`} style={left ? { left: 0, right: "auto" } : undefined}>
      {children}
    </div>
  );
}

/** Holds typing for a moment, then saves. Anything still held is saved when the page or the app closes. */
export function useDraft(value: string, save: (v: string) => void, wait = 300) {
  const [text, setText] = useState(value);
  const held = useRef<{ v: string; timer: number } | null>(null);
  const saveRef = useRef(save);
  saveRef.current = save;
  const flush = useRef(() => {
    if (!held.current) return;
    clearTimeout(held.current.timer);
    const { v } = held.current;
    held.current = null;
    saveRef.current(v);
  }).current;
  useEffect(() => {
    if (!held.current) setText(value);
  }, [value]);
  useEffect(() => {
    const off = store.onSettle(flush);
    return () => {
      flush();
      off();
    };
  }, []);
  return {
    value: text,
    set(v: string) {
      setText(v);
      if (held.current) clearTimeout(held.current.timer);
      held.current = { v, timer: window.setTimeout(flush, wait) };
    },
    flush,
  };
}
export function DraftInput({ value, save, onEnter, onRemove, label, ...rest }: { value: string; save: (v: string) => void; onEnter?: () => void; onRemove?: () => void; label: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const d = useDraft(value, save);
  return (
    <input
      type="text"
      aria-label={label}
      {...rest}
      value={d.value}
      onChange={(e) => d.set(e.target.value)}
      onBlur={d.flush}
      onKeyDown={(e) => {
        if (e.key === "Enter" && onEnter) (d.flush(), onEnter());
        if (e.key === "Backspace" && !d.value && onRemove) (e.preventDefault(), onRemove());
      }}
    />
  );
}
export function DraftArea({ value, save, label, className, placeholder, focus }: { value: string; save: (v: string) => void; label: string; className: string; placeholder: string; focus?: boolean }) {
  const d = useDraft(value, save);
  return (
    <textarea aria-label={label} className={className} rows={1} autoFocus={focus} placeholder={placeholder} value={d.value} onBlur={d.flush} onChange={(e) => d.set(e.target.value.replace(/\n/g, className.includes("title") ? "" : "\n"))} onKeyDown={(e) => className.includes("title") && e.key === "Enter" && (e.preventDefault(), e.currentTarget.blur())} />
  );
}

/** The person's picture, or the first letter of their name, or an outline of a person. */
export const Avatar = ({ name, photo, big }: { name: string; photo: string | null; big?: boolean }) => (
  <span className={`avatar${big ? " big t-title2" : " t-callout"}${photo || name.trim() ? "" : " blank"}`} aria-hidden>{photo ? <img src={photo} alt="" /> : name.trim() ? [...name.trim()][0].toUpperCase() : <Icon n="person" size={big ? 24 : 14} />}</span>
);

export function Check({ i, onToggle, className = "" }: { i: Item; onToggle: () => void; className?: string }) {
  return <input type="checkbox" className={`check ${goalClass(i.goal)} ${className}`} checked={i.done} onChange={onToggle} onPointerDown={(e) => e.stopPropagation()} aria-label={`Complete ${titleOf(i)}`} />;
}
/** What a goal needs noticing, such as "Behind, 3 weeks left". Nothing when all is well. */
export function Signal({ g, short }: { g: Goal; short?: boolean }) {
  const s = goalSignal(g), text = (short ? [s.word ?? s.left] : [s.word, s.left]).filter(Boolean).join(", ");
  return text ? <span className={`signal t-sub${s.bad ? " bad" : ""}`}>{text}</span> : null;
}
export const Bar = ({ done, total }: { done: number; total: number }) => (
  <span className="bar" role="img" aria-label={`${done} of ${total} tasks done this week`}>
    {total > 0 && total <= 12 ? Array.from({ length: total }, (_, k) => <i key={k} className={k < done ? "on" : ""} />) : total ? <><i className="on" style={{ flex: done }} /><i style={{ flex: total - done }} /></> : <i />}
  </span>
);
export function Choice({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <select id={id} className="field" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </div>
  );
}

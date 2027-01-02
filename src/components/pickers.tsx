import { useEffect, useId, useRef, useState } from "react";
import { addDays, addMonths, dayNum, duration, isDate, longDate, monthName, monthOf, nowMins, shortDate, time, today, weekOf } from "../planner/dates";
import { phone } from "../desktop";
import { typedLength, typedTime } from "../planner/typed";
import { Icon, Pop } from "./bits";

/** The field can still be typed in. Its pop-up replaces the one the system would draw. */
export function DateField({ id, value, min, onChange }: { id: string; value: string; min?: string; onChange: (d: string) => void }) {
  const [open, setOpen] = useState<false | "mouse" | "keys">(false);
  const input = useRef<HTMLInputElement>(null);
  const picked = () => (setOpen(false), input.current?.focus());
  return (
    <div className="anchor pick">
      {phone ? <input ref={input} id={id} type="text" inputMode="none" readOnly className="field" placeholder="None" value={isDate(value) ? shortDate(value) + (value.slice(0, 4) === today().slice(0, 4) ? "" : ` ${value.slice(0, 4)}`) : ""} onClick={() => setOpen("mouse")} /> : <input ref={input} id={id} type="date" className="field" value={value} min={min} onChange={(e) => onChange(e.target.value)} onClick={() => setOpen("mouse")}
        onKeyDown={(e) => {
          if (e.key === " " || e.key === "F4" || (e.altKey && e.key === "ArrowDown")) (e.preventDefault(), setOpen("keys"));
          if (e.key === "Enter" || e.key === "Tab") setOpen(false);
        }} />}
      <button type="button" className="icon-btn dim" aria-label="Open Calendar" title="Open Calendar" aria-haspopup="dialog" aria-expanded={!!open} onClick={() => setOpen(open ? false : "keys")}><Icon n="calendar" size={15} /></button>
      {open && <Pop close={() => setOpen(false)} label="Calendar" left><Month value={value} min={min} enter={open === "keys"} pick={(d) => (onChange(d), picked())} /></Pop>}
    </div>
  );
}

export function Month({ value, min, at: from, enter, pick }: { value: string; min?: string; /** Where to open without a value */ at?: string | null; enter: boolean; pick: (d: string) => void }) {
  const [at, setAt] = useState(isDate(value) ? value : (from ?? today()));
  const [keys, setKeys] = useState(enter);
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => void (isDate(value) && setAt(value)), [value]);
  useEffect(() => void (keys && grid.current?.querySelector<HTMLElement>("[tabindex='0']")?.focus()), [at, keys]);
  const first = monthOf(at), start = weekOf(first), now = today();
  const ok = (d: string) => !min || d >= min;
  const turn = (n: number) => (setKeys(false), setAt(addMonths(at, n)));
  const quick: [string, string][] = [["Today", now], ["Tomorrow", addDays(now, 1)], ["Next Week", addDays(weekOf(now), 7)]];
  return (
    <div className="pick-date">
      <div className="row">
        <strong className="grow" aria-live="polite">{monthName(at)} {at.slice(0, 4)}</strong>
        <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => turn(-1)}><Icon n="left" size={15} /></button>
        <button type="button" className="icon-btn" aria-label="Next month" onClick={() => turn(1)}><Icon n="right" size={15} /></button>
      </div>
      <div ref={grid} className="pick-days" role="group" aria-label={`${monthName(at)} ${at.slice(0, 4)}`}
        onKeyDown={(e) => {
          const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
          const to = by ? addDays(at, by) : e.key === "PageUp" ? addMonths(at, -1) : e.key === "PageDown" ? addMonths(at, 1) : null;
          if (to) (e.preventDefault(), setKeys(true), setAt(to));
        }}>
        {["M", "T", "W", "T", "F", "S", "S"].map((d, k) => <span key={k} className="t-sub dim" aria-hidden>{d}</span>)}
        {Array.from({ length: 42 }, (_, k) => addDays(start, k)).map((d) => (
          <button key={d} type="button" tabIndex={d === at ? 0 : -1} disabled={!ok(d)} className={`${d === now ? "now" : ""}${d.slice(0, 7) !== at.slice(0, 7) ? " dim" : ""}`} aria-label={longDate(d)} aria-pressed={d === value} onClick={() => pick(d)}>{dayNum(d)}</button>
        ))}
      </div>
      <div className="pick-quick">{quick.map(([t, d]) => <button key={t} type="button" className="btn" disabled={!ok(d)} onClick={() => pick(d)}>{t}</button>)}</div>
    </div>
  );
}

type Option = { v: number; text: string; note?: string };

function List({ label, value, near, options, enter, pick }: { label: string; value: number | null; near: number; options: Option[]; enter: boolean; pick: (v: number) => void }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = list.current!, row = box.querySelector<HTMLElement>(`[data-at="${near}"]`)!;
    box.scrollTop = row.offsetTop - box.clientHeight / 2 + row.offsetHeight / 2;
    if (enter) row.focus({ preventScroll: true });
  }, [near, enter]);
  return (
    <div ref={list} className="pick-times" role="group" aria-label={label}
      onKeyDown={(e) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        e.preventDefault();
        ((e.key === "ArrowDown" ? document.activeElement?.nextElementSibling : document.activeElement?.previousElementSibling) as HTMLElement | null)?.focus();
      }}>
      {options.map((o) => <button key={o.v} type="button" className="menu-item" data-at={o.v} tabIndex={o.v === near ? 0 : -1} aria-pressed={o.v === value} onClick={() => pick(o.v)}><span className="tick">{o.v === value && <Icon n="check" size={13} />}</span><span className="grow">{o.text}</span>{o.note && <span className="dim t-callout">{o.note}</span>}</button>)}
    </div>
  );
}

/** A field to type anything readable into, with a list of common choices. It saves on Enter, on leaving the field, or once a time ends in am or pm. */
function Typed({ id, text, read, help, label, icon, snug, onChange, ...list }: { id: string; text: string; read: (s: string) => number | null; help: string; label: string; icon: "clock" | "down"; snug?: boolean; onChange: (v: number | null) => void; value: number | null; near: number; options: Option[] }) {
  const [open, setOpen] = useState<false | "mouse" | "keys">(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const input = useRef<HTMLInputElement>(null), err = useId();
  const drop = () => (setDraft(null), setBad(false));
  const commit = () => {
    if (draft === null || draft.trim() === text) return drop();
    const v = draft.trim() ? read(draft) : null;
    if (draft.trim() && v === null) return setBad(true);
    drop();
    if (v !== list.value) onChange(v);
  };
  const type = (t: string) => {
    (setDraft(t), setBad(false), setOpen(false));
    // Nothing can follow am or pm, so there's no need to wait for Enter.
    const v = /\d\s*[ap]\.?m\.?$/i.test(t) ? read(t) : null;
    if (v !== null && v !== list.value) onChange(v);
  };
  return (
    <div className={`anchor pick${snug ? " snug" : ""}`}>
      <input ref={input} id={id} type="text" className="field" autoComplete="off" spellCheck={false} placeholder="None" value={draft ?? text} aria-invalid={bad || undefined} aria-describedby={bad ? err : undefined}
        onChange={(e) => type(e.target.value)} onBlur={commit}
        onClick={(e) => { if (draft === null && !open) (e.currentTarget.select(), setOpen("mouse")); }}
        onKeyDown={(e) => {
          if (e.key === "F4" || e.key === "ArrowDown") (e.preventDefault(), commit(), setOpen("keys"));
          if (e.key === "Enter") commit();
          if (e.key === "Enter" || e.key === "Tab") setOpen(false);
          if (e.key === "Escape" && draft !== null) (e.stopPropagation(), drop());
        }} />
      <button type="button" className="icon-btn dim" aria-label={`Open ${label}`} title={`Open ${label}`} aria-haspopup="dialog" aria-expanded={!!open} onClick={() => setOpen(open ? false : "keys")}><Icon n={icon} size={icon === "down" ? 16 : 15} /></button>
      {bad && <p id={err} className="err t-callout" role="alert">{help}</p>}
      {open && <Pop close={() => setOpen(false)} label={label} left><List {...list} label={label} enter={open === "keys"} pick={(v) => (drop(), onChange(v), setOpen(false), input.current?.focus())} /></Pop>}
    </div>
  );
}

const withOwn = (all: number[], own: number | null) => [...new Set(own === null ? all : [...all, own])].sort((a, b) => a - b);
const HALVES = Array.from({ length: 48 }, (_, k) => k * 30);
/** Opens at the next half hour from now when nothing is set. */
const soon = () => Math.min(1410, Math.ceil(nowMins() / 30) * 30);
const TIME_HELP = "Try 2:30 pm or 14:30.";

export const TimeField = ({ id, value, onChange }: { id: string; value: number | null; onChange: (m: number | null) => void }) => (
  <Typed id={id} text={value === null ? "" : time(value)} read={(s) => typedTime(s)} help={TIME_HELP} label="Times" icon="clock" onChange={onChange}
    value={value} near={value ?? soon()} options={withOwn(HALVES, value).map((v) => ({ v, text: time(v) }))} />
);

const LENGTHS = [5, 10, 15, 30, 45, 60, 90, 120, 180, 240, 480];
export const LengthField = ({ id, value, onChange }: { id: string; value: number; onChange: (m: number) => void }) => (
  <Typed id={id} text={duration(value)} read={typedLength} help="Try 50 min or 1 hr 20, up to 24 hours." label="Lengths" icon="down" snug onChange={(v) => v && onChange(v)}
    value={value} near={value} options={withOwn(LENGTHS, value).map((v) => ({ v, text: duration(v) }))} />
);

/** The end is never stored. It is the start plus the length, so choosing an end sets the length. With no start, it sets the start instead. */
export function EndField({ id, start, mins, onChange }: { id: string; start: number | null; mins: number; onChange: (p: { start?: number; mins: number }) => void }) {
  const endText = (v: number) => time(v) + (v > 1440 ? " (next day)" : "");
  if (start === null) {
    const set = (v: number | null) => {
      const end = v === 0 ? 1440 : v;
      if (end) onChange({ start: Math.max(0, end - mins), mins: Math.min(mins, end) });
    };
    return <Typed id={id} text="" read={(s) => typedTime(s)} help={TIME_HELP} label="End Times" icon="clock" onChange={set} value={null} near={soon()} options={HALVES.map((v) => ({ v, text: time(v) }))} />;
  }
  const lengths = withOwn([15, 30, 45, ...Array.from({ length: 23 }, (_, k) => 60 + k * 30)], mins);
  const read = (s: string) => {
    const t = typedTime(s, start);
    return t === null ? null : t > start ? t : t + 1440;
  };
  return <Typed id={id} text={endText(start + mins)} read={read} help={TIME_HELP} label="End Times" icon="clock" onChange={(v) => v && onChange({ mins: v - start })}
    value={start + mins} near={start + mins} options={lengths.map((m) => ({ v: start + m, text: endText(start + m), note: duration(m) }))} />;
}

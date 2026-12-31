import { useEffect, useRef, useState } from "react";
import { addDays, addMonths, dayNum, isDate, longDate, monthName, monthOf, nowMins, pad, time, today, weekOf } from "../planner/dates";
import { Icon, Pop } from "./bits";

/** The field can still be typed in. Its pop-up replaces the one the system would draw. */
function Field({ id, type, value, min, onType, label, icon, children }: { id: string; type: "date" | "time"; value: string; min?: string; onType: (v: string) => void; label: string; icon: "calendar" | "clock"; children: (close: () => void, enter: boolean) => React.ReactNode }) {
  const [open, setOpen] = useState<false | "mouse" | "keys">(false);
  const input = useRef<HTMLInputElement>(null);
  const picked = () => (setOpen(false), input.current?.focus());
  return (
    <div className="anchor pick">
      <input ref={input} id={id} type={type} className="field" value={value} min={min} onChange={(e) => onType(e.target.value)} onClick={() => setOpen("mouse")}
        onKeyDown={(e) => {
          if (e.key === " " || e.key === "F4" || (e.altKey && e.key === "ArrowDown")) (e.preventDefault(), setOpen("keys"));
          if (e.key === "Enter" || e.key === "Tab") setOpen(false);
        }} />
      <button type="button" className="icon-btn dim" aria-label={`Open ${label}`} title={`Open ${label}`} aria-haspopup="dialog" aria-expanded={!!open} onClick={() => setOpen(open ? false : "keys")}><Icon n={icon} size={15} /></button>
      {open && <Pop close={() => setOpen(false)} label={label} left>{children(picked, open === "keys")}</Pop>}
    </div>
  );
}

function Month({ value, min, enter, pick }: { value: string; min?: string; enter: boolean; pick: (d: string) => void }) {
  const [at, setAt] = useState(isDate(value) ? value : today());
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

export const DateField = ({ id, value, min, onChange }: { id: string; value: string; min?: string; onChange: (d: string) => void }) => (
  <Field id={id} type="date" value={value} min={min} onType={onChange} label="Calendar" icon="calendar">
    {(close, enter) => <Month value={value} min={min} enter={enter} pick={(d) => (onChange(d), close())} />}
  </Field>
);

function Times({ value, enter, pick }: { value: number | null; enter: boolean; pick: (m: number) => void }) {
  const list = useRef<HTMLDivElement>(null);
  const all = [...new Set([...Array.from({ length: 48 }, (_, k) => k * 30), ...(value === null ? [] : [value])])].sort((a, b) => a - b);
  // Opens at the chosen time, or at the next half hour from now.
  const near = value ?? Math.min(1410, Math.ceil(nowMins() / 30) * 30);
  useEffect(() => {
    const box = list.current!, row = box.querySelector<HTMLElement>(`[data-at="${near}"]`)!;
    box.scrollTop = row.offsetTop - box.clientHeight / 2 + row.offsetHeight / 2;
    if (enter) row.focus({ preventScroll: true });
  }, [near, enter]);
  return (
    <div ref={list} className="pick-times" role="group" aria-label="Times"
      onKeyDown={(e) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        e.preventDefault();
        ((e.key === "ArrowDown" ? document.activeElement?.nextElementSibling : document.activeElement?.previousElementSibling) as HTMLElement | null)?.focus();
      }}>
      {all.map((m) => <button key={m} type="button" className="menu-item" data-at={m} tabIndex={m === near ? 0 : -1} aria-pressed={m === value} onClick={() => pick(m)}><span className="tick">{m === value && <Icon n="check" size={13} />}</span>{time(m)}</button>)}
    </div>
  );
}

export const TimeField = ({ id, value, onChange }: { id: string; value: number | null; onChange: (m: number | null) => void }) => (
  <Field id={id} type="time" value={value === null ? "" : `${pad(Math.floor(value / 60))}:${pad(value % 60)}`} label="Times" icon="clock"
    onType={(v) => { const [h, m] = v.split(":").map(Number); onChange(v ? h * 60 + m : null); }}>
    {(close, enter) => <Times value={value} enter={enter} pick={(m) => (onChange(m), close())} />}
  </Field>
);

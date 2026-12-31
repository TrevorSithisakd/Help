import { useState } from "react";
import { alertsText, alertText, DAY, TIMES } from "../planner/alerts";
import { Icon, Pop } from "./bits";

/** Picks when to be reminded. With a usual list, "Follow importance" goes back to it. */
export function AlertsField({ id, value, usual, allDay, onChange }: { id: string; value: number[] | null; usual?: number[]; allDay?: boolean; onChange: (v: number[] | null) => void }) {
  const [open, setOpen] = useState(false);
  const fits = (l: number[]) => (allDay ? l.filter((m) => m >= DAY) : l);
  const now = value ?? usual ?? [], shown = fits(now);
  const flip = (m: number) => onChange((now.includes(m) ? now.filter((x) => x !== m) : [...now, m]).sort((a, b) => b - a));
  const Row = ({ on, text, pick }: { on: boolean; text: string; pick: () => void }) => <button type="button" className="menu-item" aria-pressed={on} onClick={pick}><span className="tick">{on && <Icon n="check" size={13} />}</span><span className="grow">{text}</span></button>;
  return (
    <div className="anchor pick">
      <button id={id} type="button" className="field drop" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>{alertsText(shown)}</button>
      {open && (
        <Pop close={() => setOpen(false)} label="Reminders" left>
          <div className="pick-times" role="group" aria-label="Reminders">
            {usual && <Row on={value === null} text="Follow importance" pick={() => onChange(null)} />}
            <Row on={!shown.length} text="None" pick={() => onChange([])} />
            {[...new Set([...fits(TIMES), ...shown])].sort((a, b) => a - b).map((m) => <Row key={m} on={now.includes(m)} text={alertText(m)} pick={() => flip(m)} />)}
          </div>
        </Pop>
      )}
    </div>
  );
}

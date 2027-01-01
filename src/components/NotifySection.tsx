import { useEffect, useState } from "react";
import { settings, setSettings } from "../data/settings";
import { phone } from "../desktop";
import { IMPORTANCE, USUAL } from "../planner/alerts";
import { allowed, askToNotify, sendTest } from "../remind";
import { toast } from "../ui";
import { AlertsField } from "./AlertsField";
import { TimeField } from "./pickers";

export const OnOff = ({ label, on, set }: { label: string; on: boolean; set: (on: boolean) => void }) => (
  <div className="segment" role="group" aria-label={label}>
    <button type="button" aria-pressed={on} onClick={() => set(true)}>On</button>
    <button type="button" aria-pressed={!on} onClick={() => set(false)}>Off</button>
  </div>
);
const HINT = { low: "Good to know, not a problem to miss.", normal: "Most tasks and events start here.", high: "Things you can’t miss." };

export function NotifySection() {
  const s = settings();
  const [ok, setOk] = useState(allowed);
  useEffect(() => {
    const look = () => setOk(allowed());
    addEventListener("phone-notify", look);
    return () => removeEventListener("phone-notify", look);
  }, []);
  const device = phone ? "phone" : "PC";
  const test = async () => {
    await sendTest();
    toast("A test notification arrives in 5 seconds, even if you close Help.");
  };
  return (
    <section aria-label="Notifications">
      <div className="sect-head"><h2 className="t-title3">Notifications</h2></div>
      <div className="set-row">
        <div className="about"><b>On this {device}</b><span className="t-callout dim">{ok ? "Your other device has its own switch." : "Android is blocking notifications from Help."}</span></div>
        <div className="row">
          {!ok && s.notify && <button type="button" className="btn main" onClick={askToNotify}>Allow</button>}
          {ok && s.notify && <button type="button" className="btn" onClick={() => void test()}>Send a Test</button>}
          <OnOff label={`Notifications on this ${device}`} on={s.notify} set={(notify) => setSettings({ notify })} />
        </div>
      </div>
      {s.notify && <>
        <div className="set-row">
          <div className="about"><b>Morning summary</b><span className="t-callout dim">What’s on that day, with a link to it.</span></div>
          <div className="row">
            {s.summary && <div className="set-time"><label className="sr" htmlFor="morning">Summary time</label><TimeField id="morning" value={s.morning} onChange={(morning) => morning !== null && setSettings({ morning })} /></div>}
            <OnOff label="Morning summary" on={s.summary} set={(summary) => setSettings({ summary })} />
          </div>
        </div>
        {IMPORTANCE.map(([k, name]) => (
          <div className="set-row" key={k}>
            <label className="about" htmlFor={`usual-${k}`}><b>{name} importance</b><span className="t-callout dim">{HINT[k]}</span></label>
            <div className="set-alerts"><AlertsField id={`usual-${k}`} value={s.alerts?.[k] ?? USUAL[k]} onChange={(v) => setSettings({ alerts: { ...s.alerts, [k]: v ?? [] } })} /></div>
          </div>
        ))}
      </>}
    </section>
  );
}

import { useEffect, useState } from "react";
import { settings, setSettings } from "../data/settings";
import { phone } from "../desktop";
import { IMPORTANCE, USUAL } from "../planner/alerts";
import { connectDiscord, disconnectDiscord, testDiscord } from "../relay";
import { allowed, askToNotify, sendTest } from "../remind";
import { setUi, toast, useUi } from "../ui";
import { AlertsField } from "./AlertsField";
import { TimeField } from "./pickers";

export const OnOff = ({ label, on, set }: { label: string; on: boolean; set: (on: boolean) => void }) => (
  <div className="segment" role="group" aria-label={label}>
    <button type="button" aria-pressed={on} onClick={() => set(true)}>On</button>
    <button type="button" aria-pressed={!on} onClick={() => set(false)}>Off</button>
  </div>
);
const HINT = { low: "Good to know, not a problem to miss.", normal: "Most tasks and events start here.", high: "Things you can’t miss." };

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));
const AWAY = "The sync server couldn’t be reached. Check your internet connection and try again.";
const TROUBLE: Record<string, string> = {
  hook: "Discord didn’t accept that webhook URL. Copy it again from the channel’s settings.",
  discord: "Discord didn’t answer. Try again in a minute.",
};
/** The same reminders in a Discord channel. The server posts them, so it is the one part that can read anything. */
function Discord() {
  const { relay } = useUi();
  const [open, setOpen] = useState(false);
  const [hook, setHook] = useState("");
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState("");
  if (!relay) return null;
  const close = () => (setOpen(false), setHook(""), setBad(""));
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setBad("");
    try {
      await connectDiscord(hook);
      close();
    } catch (e) {
      setBad(TROUBLE[why(e)] ?? AWAY);
    }
    setBusy(false);
  };
  const test = async () => {
    setBusy(true);
    await testDiscord().then(() => toast("A test is in your Discord channel."), (e) => why(e) !== "hook" && toast(TROUBLE[why(e)] ?? AWAY));
    setBusy(false);
  };
  const ask = () => setUi({
    ask: {
      title: "Disconnect Discord?", text: "Reminders stop going to your channel, and the server erases the ones it holds.",
      choices: [{ label: "Disconnect", danger: true, pick: () => (setUi({ ask: null }), void disconnectDiscord().catch(() => toast(AWAY))) }],
    },
  });
  const on = relay.discord === "ok";
  return (
    <form className="set-row pair" aria-label="Discord" onSubmit={go}>
      <div className="about">
        <b>{on ? "Discord is connected" : "Discord"}</b>
        <span className="t-callout dim">{on ? "Your summary and reminders also go to your channel, even when all your devices are off." : relay.discord === "gone" ? "The channel’s webhook was deleted, so reminders have stopped. Connect a new one to go on." : relay.state === "off" ? "Gets your reminders into a Discord channel, even when all your devices are off. Turn on Sync Anywhere first, under Sync." : "Gets your summary and reminders into a Discord channel, even when all your devices are off."}</span>
      </div>
      {open ? <>
        <div className="row">
          <input autoFocus className="set-name recovery" aria-label="Webhook URL" placeholder="Webhook URL" type="password" autoComplete="off" value={hook} onChange={(e) => (setHook(e.target.value), setBad(""))} />
          <button type="button" className="btn" disabled={busy} onClick={close}>Cancel</button>
          <button className="btn main" disabled={busy || !hook.trim()}>{busy ? "Connecting" : "Connect"}</button>
        </div>
        <div className="how t-callout">
          <p>In Discord, on a server of your own, open the channel’s settings, then Integrations, then Webhooks. Make a webhook and copy its URL.</p>
          <p><b>Who can read them:</b> Discord, and whoever runs Help’s sync server, can read the titles and times of your reminders. The rest of your planner stays locked.</p>
        </div>
      </> : on ? (
        <div className="row">
          <button type="button" className="btn" disabled={busy} onClick={() => void test()}>Send a Test</button>
          <button type="button" className="btn" onClick={ask}>Disconnect</button>
        </div>
      ) : relay.state !== "off" && <button type="button" className="btn" onClick={() => setOpen(true)}>Connect</button>}
      {bad && <p className="err t-callout" role="alert">{bad}</p>}
    </form>
  );
}

export function NotifySection() {
  const s = settings();
  const { relay } = useUi();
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
      <Discord />
      {(s.notify || relay?.discord === "ok") && <>
        <div className="set-row">
          <div className="about"><b>Morning summary</b><span className="t-callout dim">What’s on that day, with a link to it.</span></div>
          <div className="row">
            {s.summary && <div className="set-time"><label className="sr" htmlFor="morning">Summary time</label><TimeField id="morning" value={s.morning} onChange={(morning) => morning !== null && setSettings({ morning })} /></div>}
            <OnOff label="Morning summary" on={s.summary} set={(summary) => setSettings({ summary })} />
          </div>
        </div>
        <div className="set-row">
          <div className="about"><b>Quiet hours</b><span className="t-callout dim">Reminders wait until they end, or come just before they start if that’s too late. High importance and times you set on a card still come on time.</span></div>
          <div className="row">
            {s.quiet && <>
              <div className="set-time"><label className="sr" htmlFor="quiet-from">Quiet from</label><TimeField id="quiet-from" value={s.quietFrom} onChange={(quietFrom) => quietFrom !== null && setSettings({ quietFrom })} /></div>
              <span style={{ marginRight: "0.5rem" }}>to</span>
              <div className="set-time"><label className="sr" htmlFor="quiet-to">Quiet until</label><TimeField id="quiet-to" value={s.quietTo} onChange={(quietTo) => quietTo !== null && setSettings({ quietTo })} /></div>
            </>}
            <OnOff label="Quiet hours" on={s.quiet} set={(quiet) => setSettings({ quiet })} />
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

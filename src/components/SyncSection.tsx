import { useEffect, useState } from "react";
import { phone } from "../desktop";
import { canLink, connect, disconnect, offer, stopOffer, syncNow } from "../link";
import { join, syncAnywhere, turnOff, turnOn } from "../relay";
import { setUi, toast, useUi } from "../ui";

const other = phone ? "PC" : "phone";

function ago(at: string) {
  const mins = Math.floor((Date.now() - Date.parse(at)) / 60_000);
  return mins < 1 ? "just now" : mins < 60 ? `${mins} min ago` : mins < 1440 ? `${Math.floor(mins / 60)} hr ago` : `${Math.floor(mins / 1440)} ${mins < 2880 ? "day" : "days"} ago`;
}
const askToDisconnect = () => setUi({
  ask: {
    title: `Disconnect your ${other}?`, text: "Your tasks and goals stay on both. Changes stop going across until you connect again.",
    choices: [{ label: "Disconnect", danger: true, pick: () => (setUi({ ask: null }), void disconnect()) }],
  },
});

/** Pairing on the PC: type the code that the phone shows. The address is only asked for when the phone can't be found. */
function EnterCode() {
  const [code, setCode] = useState("");
  const [address, setAddress] = useState<string | null>(null);
  const [state, setState] = useState<"" | "busy" | "code" | "lost">("");
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    setState("busy");
    try {
      await connect(code.replace(/\D/g, ""), address?.trim() || null);
    } catch (e) {
      if (/wrong code/.test(String(e))) return setState("code");
      setAddress(address ?? "");
      setState("lost");
    }
  };
  return (
    <form className="set-row pair" onSubmit={go}>
      <div className="about"><b>Connect your phone</b><span className="t-callout dim">On your phone, open Help, then Settings, Sync and Show Code. Both need to be on the same Wi-Fi.</span></div>
      <div className="row">
        <input className="set-name code" aria-label="Code from your phone" placeholder="6-digit code" inputMode="numeric" autoComplete="off" maxLength={7} value={code} onChange={(e) => (setCode(e.target.value), setState(""))} />
        {address !== null && <input className="set-name" aria-label="Phone’s address" placeholder="Address on phone" autoComplete="off" value={address} onChange={(e) => (setAddress(e.target.value), setState(""))} />}
        <button className="btn main" disabled={state === "busy" || code.replace(/\D/g, "").length !== 6}>{state === "busy" ? "Connecting" : "Connect"}</button>
      </div>
      {state === "code" && <p className="err t-callout" role="alert">That code didn’t work. Check it, or show a new one on your phone.</p>}
      {state === "lost" && <p className="err t-callout" role="alert">Your phone wasn’t found. Keep its code on screen and check both are on the same Wi-Fi. If they are, type the address shown under the code.</p>}
    </form>
  );
}

function ShowCode() {
  const { offer: shown } = useUi();
  useEffect(() => () => void stopOffer(), []);
  return (
    <div className="set-row pair">
      <div className="about"><b>Connect your PC</b><span className="t-callout dim">{shown ? "On your PC, open Help, then Settings and Sync, and type this code. It works for 10 minutes." : "Your tasks and goals stay the same on both. They need to be on the same Wi-Fi."}</span></div>
      {shown ? (
        <div className="offer"><output className="t-large" aria-label="Code">{shown.code.slice(0, 3)} {shown.code.slice(3)}</output>{shown.address && <span className="t-callout dim">Address: {shown.address}</span>}</div>
      ) : <button type="button" className="btn main" onClick={() => void offer()}>Show Code</button>}
    </div>
  );
}

const inFours = (code: string) => code.match(/.{4}/g)!.join(" ");
const TROUBLE: Record<string, string> = {
  invite: "That invite code didn’t work. Check it with the person who gave it to you.",
  code: "That isn’t a whole recovery code. It has 8 groups of 4 letters and numbers.",
  "no planner": "Nothing was found for that recovery code. Sync Anywhere may have been turned off and on again since, which makes a new code.",
};

/** Syncing through the server: off, being set up, or on. */
function Anywhere({ state, at, code, discord }: NonNullable<ReturnType<typeof useUi>["relay"]>) {
  const [how, setHow] = useState<"" | "invite" | "code">("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState("");
  const [shown, setShown] = useState(false);
  const pick = (h: typeof how) => (setHow(h), setText(""), setBad(""));
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setBad("");
    try {
      if (how === "code") await join(text);
      else (await turnOn(text), setShown(true));
      pick("");
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      setBad(TROUBLE[why] ?? "The sync server couldn’t be reached. Check your internet connection and try again.");
    }
    setBusy(false);
  };
  const off = (everywhere: boolean) => {
    setUi({ ask: null });
    setShown(false);
    turnOff(everywhere).catch(() => toast("The sync server couldn’t be reached, so nothing was turned off. Try again in a moment."));
  };
  const askToTurnOff = () => setUi({
    ask: {
      title: "Turn off Sync Anywhere?", text: "Your tasks and goals stay on every device. Turning it off everywhere also erases the locked copy on the server, and the recovery code stops working." + (discord === "ok" ? " Discord reminders stop too." : ""),
      choices: [{ label: "Turn Off Here", pick: () => off(false) }, { label: "Turn Off Everywhere", danger: true, pick: () => off(true) }],
    },
  });
  if (state === "off") return (
    <form className="set-row pair" onSubmit={go}>
      <div className="about"><b>Sync Anywhere</b><span className="t-callout dim">{how === "code" ? "On a device that has it on, open Settings, then Sync and Recovery Code." : how === "invite" ? "Only on your first device. On the others, use the recovery code it gives you, or they get a planner of their own." : "Keeps your devices the same on any network. Everything is locked before it leaves, so the server can’t read it."}</span></div>
      {how ? (
        <div className="row">
          <input key={how} autoFocus className={`set-name${how === "code" ? " recovery" : ""}`} aria-label={how === "code" ? "Recovery code" : "Invite code"} placeholder={how === "code" ? "Recovery code" : "Invite code"} autoComplete="off" autoCapitalize="off" spellCheck={false} value={text} onChange={(e) => (setText(e.target.value), setBad(""))} />
          <button type="button" className="btn" disabled={busy} onClick={() => pick("")}>Cancel</button>
          <button className="btn main" disabled={busy || !text.trim()}>{busy ? "Turning On" : "Turn On"}</button>
        </div>
      ) : (
        <div className="row">
          <button type="button" className="btn" onClick={() => pick("code")}>Use Recovery Code</button>
          <button type="button" className="btn main" onClick={() => pick("invite")}>Turn On</button>
        </div>
      )}
      {bad && <p className="err t-callout" role="alert">{bad}</p>}
    </form>
  );
  return (
    <>
      <div className="set-row">
        <div className="about">
          <b>Sync Anywhere is on</b>
          <span className="t-callout dim" role="status">{state === "old" ? "Update Help on this device so it can sync again." : `${at ? `Last synced ${ago(at)}. ` : ""}${state === "ok" ? "Changes go across on any network." : "The server can’t be reached right now. Changes go across when it can."}`}</span>
        </div>
        <div className="row">
          {state !== "ok" && <button type="button" className="btn" onClick={() => void syncAnywhere()}>Try Again</button>}
          <button type="button" className="btn" aria-expanded={shown} onClick={() => setShown(!shown)}>{shown ? "Hide Code" : "Recovery Code"}</button>
          <button type="button" className="btn" onClick={askToTurnOff}>Turn Off</button>
        </div>
      </div>
      {shown && code && (
        <div className="set-row">
          <div className="about">
            <output className="recovery" aria-label="Recovery code">{inFours(code)}</output>
            <span className="t-callout dim">Keep this somewhere safe and private. It adds another device, or brings your planner back if you lose this one. Anyone who has it can read your planner.</span>
          </div>
          <button type="button" className="btn" onClick={() => void navigator.clipboard.writeText(inFours(code)).then(() => toast("Recovery code copied"), () => toast("Couldn’t copy it. Write it down instead."))}>Copy</button>
        </div>
      )}
    </>
  );
}

type Now = Pick<ReturnType<typeof useUi>, "link" | "relay">;
export const canSync = ({ relay }: Now) => canLink() || !!relay;
/** In a few words, for the list of settings */
export function syncState({ link, relay }: Now) {
  const last = [link?.at, relay?.at].filter((t) => !!t).sort().at(-1);
  return (relay && relay.state !== "off") || link ? (last ? `Synced ${ago(last!)}` : "On") : "Off";
}
export function SyncSection() {
  const { link, relay } = useUi();
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  if (!canLink() && !relay) return null;
  // The phone only hears from the PC while both are open, so a quiet minute means the PC has gone.
  const away = link?.state === "away" || (phone && !!link && (!link.at || Date.now() - Date.parse(link.at) > 60_000));
  return (
    <section aria-label="Sync">
      {!canLink() ? null : !link ? (phone ? <ShowCode /> : <EnterCode />) : (
        <div className="set-row">
          <div className="about">
            <b>{link.state === "old" ? "One app needs an update" : !away ? `Connected to your ${other}` : `Waiting for your ${other}`}</b>
            <span className="t-callout dim" role="status">{link.at && `Last synced ${ago(link.at)}. `}{link.state === "old" ? "Update Help on both devices so they can sync." : away || phone ? `Changes go across while Help is open on both and they’re on the same Wi-Fi.` : ""}</span>
          </div>
          <div className="row">
            {!phone && <button type="button" className="btn" onClick={() => void syncNow()}>Sync Now</button>}
            <button type="button" className="btn" onClick={askToDisconnect}>Disconnect</button>
          </div>
        </div>
      )}
      {relay && <Anywhere {...relay} />}
    </section>
  );
}

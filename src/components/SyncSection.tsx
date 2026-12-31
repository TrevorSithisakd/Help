import { useEffect, useState } from "react";
import { phone } from "../desktop";
import { canLink, connect, disconnect, offer, stopOffer, syncNow } from "../link";
import { setUi, useUi } from "../ui";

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
      <div className="about"><b>Connect your phone</b><span className="t-callout dim">On your phone, open Help, then Settings, then Show Code. Both need to be on the same Wi-Fi.</span></div>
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
      <div className="about"><b>Connect your PC</b><span className="t-callout dim">{shown ? "On your PC, open Help, then Settings, and type this code. It works for 10 minutes." : "Your tasks and goals stay the same on both. They need to be on the same Wi-Fi."}</span></div>
      {shown ? (
        <div className="offer"><output className="t-large" aria-label="Code">{shown.code.slice(0, 3)} {shown.code.slice(3)}</output>{shown.address && <span className="t-callout dim">Address: {shown.address}</span>}</div>
      ) : <button type="button" className="btn main" onClick={() => void offer()}>Show Code</button>}
    </div>
  );
}

export function SyncSection() {
  const { link } = useUi();
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  if (!canLink()) return null;
  // The phone only hears from the PC while both are open, so a quiet minute means the PC has gone.
  const away = link?.state === "away" || (phone && !!link && (!link.at || Date.now() - Date.parse(link.at) > 60_000));
  return (
    <section aria-label="Sync">
      <div className="sect-head"><h2 className="t-title3">Sync</h2></div>
      {!link ? (phone ? <ShowCode /> : <EnterCode />) : (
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
    </section>
  );
}

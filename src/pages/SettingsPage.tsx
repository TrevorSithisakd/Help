import { AnywhereSection } from "../components/AnywhereSection";
import { BackupSection } from "../components/BackupSection";
import { NotifySection, OnOff } from "../components/NotifySection";
import { SyncSection } from "../components/SyncSection";
import { LengthField } from "../components/pickers";
import { useRef } from "react";
import { setPhoto, settings, setSettings } from "../data/settings";
import { useStore } from "../data/store";
import type { TextSize, Theme } from "../data/types";
import { phone } from "../desktop";
import { canLink } from "../link";
import { toast } from "../ui";
import { Avatar, DraftInput } from "../components/bits";
import { version } from "../../package.json";

const THEMES: [Theme, string][] = [["system", phone ? "Match Phone" : "Match Windows"], ["light", "Light"], ["dark", "Dark"]];
const SIZES: [TextSize, string][] = [["default", "Default"], ["large", "Large"], ["larger", "Larger"]];
const Half = ({ theme }: { theme: "light" | "dark" }) => <span className="half" data-theme={theme}><i /><i /><i /></span>;

export function SettingsPage() {
  useStore();
  const s = settings();
  const file = useRef<HTMLInputElement>(null);
  const choose = async (f?: File) => {
    if (f) await setPhoto(f).catch(() => toast("That file couldn’t be opened as a picture. Try a JPG or PNG."));
  };
  return (
    <main className="page"><article>
      <h1 className="t-large">Settings</h1>
      <section aria-label="User">
        <div className="sect-head"><h2 className="t-title3">User</h2></div>
        <div className="set-row">
          <Avatar name={s.name} photo={s.photo} big />
          <div className="about"><b>Profile picture</b><span className="t-callout dim">The middle of the picture is used.</span></div>
          <div className="row">
            <input ref={file} type="file" accept="image/*" hidden aria-label="Profile picture file" onChange={(e) => (void choose(e.target.files?.[0]), (e.target.value = ""))} />
            {s.photo && <button type="button" className="btn" onClick={() => setSettings({ photo: null })}>Remove</button>}
            <button type="button" className="btn" onClick={() => file.current!.click()}>{s.photo ? "Change Picture" : "Choose Picture"}</button>
          </div>
        </div>
        <div className="set-row">
          <div className="about"><b>Name</b><span className="t-callout dim">{phone ? "Your name and picture show at the top of Today" : "Your name and picture show in the sidebar"}{canLink() ? " and go to your other device when you sync." : " and stay on this device."}</span></div>
          <DraftInput label="Name" className="set-name" placeholder="Your name" maxLength={60} autoComplete="off" value={s.name} save={(name) => setSettings({ name })} />
        </div>
      </section>
      <section aria-label="Planning">
        <div className="sect-head"><h2 className="t-title3">Planning</h2></div>
        <div className="set-row">
          <div className="about"><b>Daily limit</b><span className="t-callout dim">{phone ? "Today" : "The Day view"} tells you when a day holds more than this. You can still add to it.</span></div>
          <div className="row">
            {s.limit > 0 && <div className="set-time"><label className="sr" htmlFor="limit">Hours a day</label><LengthField id="limit" value={s.limit} onChange={(limit) => setSettings({ limit })} /></div>}
            <OnOff label="Daily limit" on={s.limit > 0} set={(on) => setSettings({ limit: on ? 480 : 0 })} />
          </div>
        </div>
      </section>
      <NotifySection />
      <AnywhereSection />
      <SyncSection />
      <BackupSection />
      <section aria-label="Appearance">
        <div className="sect-head"><h2 className="t-title3">Appearance</h2></div>
        <div className="set-row">
          <div className="about"><b>Theme</b><span className="t-callout dim">{phone ? "Match Phone changes when your phone does." : "Match Windows changes when Windows does."}</span></div>
          <div className="themes" role="radiogroup" aria-label="Theme">
            {THEMES.map(([v, label]) => (
              <label key={v}>
                <input type="radio" name="theme" checked={s.theme === v} onChange={() => setSettings({ theme: v })} />
                <span className="pic" aria-hidden>{v !== "dark" && <Half theme="light" />}{v !== "light" && <Half theme="dark" />}</span>
                <span>{label}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="set-row">
          <div className="about"><b>Text size</b><span className="t-callout dim">Everything grows with the text.</span></div>
          <div className="segment" role="group" aria-label="Text size">
            {SIZES.map(([v, label]) => <button key={v} type="button" aria-pressed={s.textSize === v} onClick={() => setSettings({ textSize: v })}>{label}</button>)}
          </div>
        </div>
      </section>
      <section aria-label="About">
        <div className="sect-head"><h2 className="t-title3">About</h2></div>
        <div className="set-row">
          <div className="about"><b>Version</b><span className="t-callout dim">Handy to mention if something goes wrong.</span></div>
          <span>{version} for {phone ? "Android" : "Windows"}</span>
        </div>
      </section>
    </article></main>
  );
}

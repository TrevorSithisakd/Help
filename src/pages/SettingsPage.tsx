import { AnywhereSection } from "../components/AnywhereSection";
import { BackupSection } from "../components/BackupSection";
import { NotifySection, OnOff } from "../components/NotifySection";
import { SyncSection } from "../components/SyncSection";
import { LengthField, TimeField } from "../components/pickers";
import { useRef, type ReactNode } from "react";
import { setPhoto, settings, setSettings } from "../data/settings";
import { useStore } from "../data/store";
import type { TextSize, Theme } from "../data/types";
import { desktop, phone } from "../desktop";
import { keyNames } from "../planner/keys";
import { swap, href } from "../router";
import { canAdd } from "../components/AnywhereSection";
import { canSync, syncState } from "../components/SyncSection";
import { canBackUp } from "../backup";
import { hasTile } from "../anywhere";
import { getUi, toast, useUi } from "../ui";
import { DAYS, duration, time } from "../planner/dates";
import { Avatar, Choice, DraftInput, Icon } from "../components/bits";
import { version } from "../../package.json";

const THEMES: [Theme, string][] = [["system", phone ? "Match Phone" : "Match Windows"], ["light", "Light"], ["dark", "Dark"]];
const SIZES: [TextSize, string][] = [["default", "Default"], ["large", "Large"], ["larger", "Larger"]];
const Half = ({ theme }: { theme: "light" | "dark" }) => <span className="half" data-theme={theme}><i /><i /><i /></span>;

/** Settings about the person and the look */
function General() {
  const s = settings();
  const file = useRef<HTMLInputElement>(null);
  const choose = async (f?: File) => {
    if (f) await setPhoto(f).catch(() => toast("That file couldn’t be opened as a picture. Try a JPG or PNG."));
  };
  return (
    <section aria-label="General">
        <div className="set-row">
          <Avatar name={s.name} photo={s.photo} big />
          <div className="about"><b>Picture</b></div>
          <div className="row">
            <input ref={file} type="file" accept="image/*" hidden aria-label="Profile picture file" onChange={(e) => (void choose(e.target.files?.[0]), (e.target.value = ""))} />
            {s.photo && <button type="button" className="btn" onClick={() => setSettings({ photo: null })}>Remove</button>}
            <button type="button" className="btn" onClick={() => file.current!.click()}>{s.photo ? "Change" : "Choose"}<span className="sr"> Picture</span></button>
          </div>
        </div>
        <div className="set-row">
          <div className="about"><b>Name</b><span className="t-callout dim">Shows {phone ? "at the top of Today" : "in the sidebar"}, with your picture.</span></div>
          <DraftInput label="Name" className="set-name" placeholder="Your name" maxLength={60} autoComplete="off" value={s.name} save={(name) => setSettings({ name })} />
        </div>
        <div className="set-row">
          <div className="about"><b>Theme</b></div>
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
          <div className="about"><b>Text size</b></div>
          <div className="segment" role="group" aria-label="Text size">
            {SIZES.map(([v, label]) => <button key={v} type="button" aria-pressed={s.textSize === v} onClick={() => setSettings({ textSize: v })}>{label}</button>)}
          </div>
        </div>
    </section>
  );
}
function Planning() {
  const s = settings();
  return (
    <section aria-label="Planning">
        <div className="set-row">
          <div className="about"><b>Daily limit</b><span className="t-callout dim">Tells you when a day holds more than this.</span></div>
          <div className="row">
            {s.limit > 0 && <div className="set-time"><label className="sr" htmlFor="limit">Hours a day</label><LengthField id="limit" value={s.limit} onChange={(limit) => setSettings({ limit })} /></div>}
          </div>
          <OnOff label="Daily limit" on={s.limit > 0} set={(on) => setSettings({ limit: on ? 480 : 0 })} />
        </div>
        <div className="set-row">
          <div className="about"><b>Daily Check-In</b><span className="t-callout dim">{phone ? "Shows on Today" : "Shows in the sidebar"} from this time.</span></div>
          <div className="row">
            {s.daily && <div className="set-time"><label className="sr" htmlFor="evening">Daily Check-In time</label><TimeField id="evening" value={s.evening} onChange={(evening) => evening !== null && setSettings({ evening })} /></div>}
          </div>
          <OnOff label="Daily Check-In" on={s.daily} set={(daily) => setSettings({ daily })} />
        </div>
        <div className="set-row">
          <div className="about"><b>Weekly Reset</b><span className="t-callout dim">10 minutes to look back and plan.</span></div>
          <div className="row">
            {s.weekly && <>
              <div className="set-day"><Choice label="Weekly Reset day" value={String(s.resetDay)} options={DAYS.map((d, k) => [String(k), d])} onChange={(v) => setSettings({ resetDay: Number(v) })} /></div>
              <div className="set-time"><label className="sr" htmlFor="reset-at">Weekly Reset time</label><TimeField id="reset-at" value={s.resetAt} onChange={(resetAt) => resetAt !== null && setSettings({ resetAt })} /></div>
            </>}
          </div>
          <OnOff label="Weekly Reset" on={s.weekly} set={(weekly) => setSettings({ weekly })} />
        </div>
    </section>
  );
}

type Part = { id: string; name: string; icon: string; /** How it is set now */ now(): string; Body: () => ReactNode };
const at = (on: boolean, text: string) => (on ? [text] : []);
const PARTS: Part[] = [
  { id: "general", name: "General", icon: "person", Body: General, now: () => { const s = settings(); return [s.name.trim() || "No name", THEMES.find(([t]) => t === s.theme)![1]].join(", "); } },
  { id: "planning", name: "Planning", icon: "today", Body: Planning, now: () => { const s = settings(); return [...at(s.daily, `Check-in at ${time(s.evening)}`), ...at(s.limit > 0, `${duration(s.limit)} a day`)].join(", ") || "No daily check-in or limit"; } },
  { id: "notifications", name: "Notifications", icon: "bell", Body: NotifySection, now: () => { const s = settings(); return s.notify ? (s.summary ? `Summary at ${time(s.morning)}` : "On") : "Off"; } },
  { id: "add", name: "Quick Add", icon: "plus", Body: AnywhereSection, now: () => { const s = settings(); return desktop ? (s.anywhere ? keyNames(s.keys) : "Off") : hasTile() ? "Button added" : "From any app"; } },
  { id: "sync", name: "Sync", icon: "sync", Body: SyncSection, now: () => syncState(getUi()) },
  { id: "backup", name: "Backup", icon: "box", Body: BackupSection, now: () => "Every day" },
];

export function SettingsPage({ part }: { part: string | null }) {
  useStore();
  useUi();
  const parts = PARTS.filter((p) => p.id === "add" ? canAdd() : p.id === "sync" ? canSync(getUi()) : p.id === "backup" ? canBackUp() : true);
  const open = parts.find((p) => p.id === part) ?? (phone ? null : parts[0]);
  const list = (
    <nav className="set-list" aria-label="Settings">
      {parts.map((p) => (
        <a key={p.id} href={href({ page: "settings", part: p.id })} aria-current={open === p ? "page" : undefined} {...(phone ? {} : { onClick: (e: React.MouseEvent) => (e.preventDefault(), swap({ page: "settings", part: p.id })) })}>
          <Icon n={p.icon} size={18} /><span className="grow"><b>{p.name}</b><span className="t-callout dim">{p.now()}</span></span>{phone && <Icon n="right" size={16} />}
        </a>
      ))}
    </nav>
  );
  const about = <p className="t-callout dim set-version">Help {version} for {phone ? "Android" : "Windows"}</p>;
  if (phone) return (
    <main className="page"><article>
      <h1 className="t-large">{open?.name ?? "Settings"}</h1>
      {open ? <open.Body key={open.id} /> : <>{list}{about}</>}
    </article></main>
  );
  return (
    <main className="page"><div className="set-split">
      <div className="set-side"><h1 className="t-large">Settings</h1>{list}{about}</div>
      {open && <article><h2 className="t-title2">{open.name}</h2><open.Body key={open.id} /></article>}
    </div></main>
  );
}

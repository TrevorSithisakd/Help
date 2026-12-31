import { settings, setSettings } from "../data/settings";
import { useStore } from "../data/store";
import type { TextSize, Theme } from "../data/types";
import { Avatar, DraftInput } from "../components/bits";

const THEMES: [Theme, string][] = [["system", "Match Windows"], ["light", "Light"], ["dark", "Dark"]];
const SIZES: [TextSize, string][] = [["default", "Default"], ["large", "Large"], ["larger", "Larger"]];
const Half = ({ theme }: { theme: "light" | "dark" }) => <span className="half" data-theme={theme}><i /><i /><i /></span>;

export function SettingsPage() {
  useStore();
  const s = settings();
  return (
    <main className="page"><article>
      <h1 className="t-large">Settings</h1>
      <section aria-label="User">
        <div className="sect-head"><h2 className="t-title3">User</h2></div>
        <div className="set-row">
          {s.name.trim() && <Avatar name={s.name} big />}
          <div className="about"><b>Name</b><span className="t-callout dim">Shown at the bottom of the sidebar. It stays on this computer.</span></div>
          <DraftInput label="Name" className="set-name" placeholder="Your name" maxLength={60} autoComplete="off" value={s.name} save={(name) => setSettings({ name })} />
        </div>
      </section>
      <section aria-label="Appearance">
        <div className="sect-head"><h2 className="t-title3">Appearance</h2></div>
        <div className="set-row">
          <div className="about"><b>Theme</b><span className="t-callout dim">Match Windows changes when Windows does.</span></div>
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
    </article></main>
  );
}

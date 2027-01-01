/** A shortcut is kept as Windows names it, such as "Ctrl+Alt+KeyA". */
const MODS = ["Ctrl", "Alt", "Shift", "Super"] as const;
const NAMES: Record<string, string> = { Super: "Win", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right", Comma: ",", Period: ".", Slash: "/", Semicolon: ";", Quote: "'", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Backquote: "`", Minus: "-", Equal: "=" };
const KEY = /^(Key[A-Z]|Digit\d|F([1-9]|1\d|2[0-4])|Space|Arrow(Up|Down|Left|Right)|Comma|Period|Slash|Semicolon|Quote|Bracket(Left|Right)|Backslash|Backquote|Minus|Equal)$/;

type Press = Pick<KeyboardEvent, "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">;
/** The shortcut that was pressed. Empty while only Ctrl and the like are down, and null for one that would get in the way of ordinary typing, such as Ctrl+C. */
export function pressedKeys(e: Press): string | null {
  if (/^(Control|Alt|Shift|Meta|OS)/.test(e.code)) return "";
  const mods = MODS.filter((_, n) => [e.ctrlKey, e.altKey, e.shiftKey, e.metaKey][n]);
  return KEY.test(e.code) && mods.length > 1 ? [...mods, e.code].join("+") : null;
}
/** "Ctrl + Alt + A", for people. */
export const keyNames = (keys: string) => keys.split("+").map((k) => NAMES[k] ?? k.replace(/^(Key|Digit)/, "")).join(" + ");

import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import type { Look, Saved } from "../anywhere";
import { showLook } from "../data/settings";
import { inWords, parseQuick } from "../planner/quickadd";
import { Icon } from "./bits";

/** The small box that a shortcut opens over any program. It has a window of its own, and the planner's window does the saving. */
export function AddBox() {
  const [text, setText] = useState("");
  const [goals, setGoals] = useState<Look["goals"]>([]);
  const [said, setSaid] = useState<{ text: string; bad?: boolean } | null>(null);
  const field = useRef<HTMLInputElement>(null), box = useRef<HTMLElement>(null);
  const sent = useRef({ id: "", timer: 0 });
  const hide = () => void invoke("anywhere_hide");
  const q = text.trim() ? parseQuick(text, goals) : null;

  useEffect(() => {
    const trouble = () => setSaid({ text: "That wasn’t saved. Press Enter to try again.", bad: true });
    const off = [
      listen<Look>("add-look", ({ payload }) => (setGoals(payload.goals), showLook(payload))),
      listen("add-open", () => (setSaid(null), field.current?.focus(), void emit("add-hello"))),
      listen<Saved>("add-saved", ({ payload }) => {
        if (payload.id !== sent.current.id) return;
        clearTimeout(sent.current.timer);
        if (payload.said === null) return trouble();
        sent.current = { id: "", timer: window.setTimeout(hide, 1100) };
        setText("");
        setSaid({ text: payload.said });
      }),
    ];
    void Promise.all(off).then(() => emit("add-hello"));
    const key = (e: KeyboardEvent) => e.key === "Escape" && (setText(""), setSaid(null), hide());
    addEventListener("keydown", key);
    const fit = new ResizeObserver(() => void invoke("anywhere_fit", { height: Math.ceil(box.current!.getBoundingClientRect().height) }));
    fit.observe(box.current!);
    return () => (off.forEach((o) => void o.then((f) => f())), removeEventListener("keydown", key), fit.disconnect());
  }, []);

  const type = (t: string) => {
    // Writing the next one keeps the box open. Other words are another task.
    clearTimeout(sent.current.timer);
    sent.current = { id: "", timer: 0 };
    setSaid(null);
    setText(t);
  };
  const add = () => {
    if (!q?.title) return;
    clearTimeout(sent.current.timer);
    const id = sent.current.id || crypto.randomUUID();
    sent.current = { id, timer: window.setTimeout(() => setSaid({ text: "Help didn’t answer. Press Enter to try again.", bad: true }), 5000) };
    setSaid(null);
    void emit("add-save", { id, text });
  };
  return (
    <main ref={box}><form className="add-box" onSubmit={(e) => (e.preventDefault(), add())}>
      <h1 className="sr">Add a task</h1>
      <label><Icon n="plus" size={20} /><span className="sr">Add a task</span>
        <input ref={field} className="t-title3" type="text" autoFocus spellCheck={false} placeholder="Try “gym tomorrow 6pm”" value={text} onChange={(e) => type(e.target.value)} /></label>
      <p className="t-callout">
        <span role="status" className={said?.bad ? "bad" : said ? "" : "dim"}>{said ? <>{!said.bad && <Icon n="check" size={14} />}{said.text}</> : q ? (q.title ? inWords(q, goals) || "No date, so it goes to Unscheduled" : "Add a name") : "Goes to Unscheduled unless you give a day"}</span>
        <span className="dim">Enter to add, Esc to cancel</span>
      </p>
    </form></main>
  );
}

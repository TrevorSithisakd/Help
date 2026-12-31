import { TaskItem, TaskList } from "@tiptap/extension-list";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useRef, useState } from "react";
import { store } from "../data/store";
import { safeUrl } from "../planner/links";
import { Icon, Pop } from "./bits";

export function Notes({ value, save }: { value: string; save: (html: string) => void }) {
  const timer = useRef(0);
  const saveRef = useRef(save);
  saveRef.current = save;
  const [linking, setLinking] = useState(false);
  const [url, setUrl] = useState("");
  const [bad, setBad] = useState(false);
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [2] }, codeBlock: false, code: false, blockquote: false, horizontalRule: false, link: { openOnClick: false, protocols: ["mailto"], defaultProtocol: "https", isAllowedUri: (u) => safeUrl(u) !== null } }),
      TaskList,
      TaskItem.configure({ nested: true, a11y: { checkboxLabel: (n) => `Complete ${n.textContent || "item"}` } }),
    ],
    content: value,
    editorProps: { attributes: { "aria-label": "Notes", role: "textbox", "aria-multiline": "true" } },
    onUpdate: () => {
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => flushRef.current(), 300);
    },
  });
  const flush = () => {
    if (!timer.current || !editor) return;
    clearTimeout(timer.current);
    timer.current = 0;
    saveRef.current(editor.isEmpty ? "" : editor.getHTML());
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => {
    const off = store.onSettle(() => flushRef.current());
    return () => {
      flushRef.current();
      off();
    };
  }, []);
  // Follows changes made elsewhere, such as Undo.
  useEffect(() => {
    if (editor && !timer.current && value !== (editor.isEmpty ? "" : editor.getHTML())) editor.commands.setContent(value, { emitUpdate: false });
  }, [value, editor]);
  const on = useEditorState({ editor, selector: ({ editor: e }) => ({ h: e?.isActive("heading"), b: e?.isActive("bold"), l: e?.isActive("bulletList"), t: e?.isActive("taskList"), a: e?.isActive("link"), empty: e?.isEmpty }) });
  if (!editor) return null;
  const tool = (label: string, icon: string, active: boolean | undefined, run: () => void) => (
    <button type="button" className={`icon-btn${active ? " on" : ""}`} aria-label={label} title={label} aria-pressed={!!active} onMouseDown={(e) => e.preventDefault()} onClick={run}><Icon n={icon} size={15} /></button>
  );
  const applyLink = () => {
    const safe = safeUrl(url);
    if (!safe) return setBad(true);
    const chain = editor.chain().focus();
    if (editor.state.selection.empty && !on?.a) chain.insertContent({ type: "text", text: url.trim(), marks: [{ type: "link", attrs: { href: safe } }] }).run();
    else chain.extendMarkRange("link").setLink({ href: safe }).run();
    setLinking(false);
  };
  return (
    <section className="editor" aria-label="Notes section">
      <div className="sect-head">
        <h2 className="t-title3">Notes</h2>
        <div className="tools anchor" role="group" aria-label="Format notes">
          {tool("Heading", "heading", on?.h, () => editor.chain().focus().toggleHeading({ level: 2 }).run())}
          {tool("Bold", "bold", on?.b, () => editor.chain().focus().toggleBold().run())}
          {tool("Bullets", "list", on?.l, () => editor.chain().focus().toggleBulletList().run())}
          {tool("Checklist", "todo", on?.t, () => editor.chain().focus().toggleTaskList().run())}
          {tool("Link", "link", on?.a, () => (setUrl(editor.getAttributes("link").href ?? ""), setBad(false), setLinking(true)))}
          {linking && (
            <Pop close={() => setLinking(false)} label="Add a link" pad>
              <form className="row" onSubmit={(e) => (e.preventDefault(), applyLink())}>
                <label className="quick grow"><span className="sr">Address</span><input type="text" autoFocus value={url} onChange={(e) => (setUrl(e.target.value), setBad(false))} placeholder="example.com" /></label>
                <button className="btn main">Add Link</button>
              </form>
              {bad && <p className="err t-callout" role="alert">Only web and email addresses work here.</p>}
            </Pop>
          )}
        </div>
      </div>
      <div style={{ position: "relative" }}>
        {on?.empty && !on.l && !on.t && !on.h && <span className="dim" aria-hidden style={{ position: "absolute", top: "0.375rem", pointerEvents: "none" }}>Write anything that helps</span>}
        <EditorContent editor={editor} />
      </div>
    </section>
  );
}

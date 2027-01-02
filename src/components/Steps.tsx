import { useEffect, useRef, type ReactNode } from "react";
import { back } from "../router";

/** One question at a time. Everything is saved as it is typed, so leaving and coming back loses nothing. */
export function Steps({ name, steps, step, to, hint, done, children }: { name: string; steps: string[]; step: number; to: (n: number) => void; hint?: ReactNode; /** Finishing, and what its button says */ done: { label: string; run: () => void }; children: ReactNode }) {
  const at = Math.min(step, steps.length), page = useRef<HTMLElement>(null), first = useRef(true);
  useEffect(() => {
    page.current!.scrollTop = 0;
    // The start of each question is read out, and Tab goes on from there.
    if (!first.current) page.current!.querySelector<HTMLElement>("h1")!.focus({ preventScroll: true });
    first.current = false;
  }, [at]);
  return (
    <main ref={page} className="page steps"><article>
      <div>
        <nav className="prog" aria-label="Steps">{steps.map((s, k) => <button key={s} type="button" className={k < at ? "on" : ""} aria-label={`${k + 1}. ${s}`} title={s} aria-current={k + 1 === at ? "step" : undefined} onClick={() => to(k + 1)} />)}</nav>
        <p className="t-callout dim">{name}, {at} of {steps.length}</p>
        <h1 className="t-large" tabIndex={-1}>{steps[at - 1]}</h1>
        {hint && <p className="dim">{hint}</p>}
      </div>
      {children}
      <div className="row foot">
        <button type="button" className="btn" onClick={() => (at > 1 ? to(at - 1) : back())}>{at > 1 ? "Back" : "Close"}</button>
        {at < steps.length ? <button type="button" className="btn main" onClick={() => to(at + 1)}>Next</button> : <button type="button" className="btn main" onClick={done.run}>{done.label}</button>}
      </div>
    </article></main>
  );
}

import { useId, useMemo, useState } from "react";
import { activeGoals, addItem, COLOURS, editGoal, goalWeek, MAX_ACTIVE, toggleDone } from "../data/actions";
import { useStore } from "../data/store";
import type { GoalStatus } from "../data/types";
import { left } from "../planner/signal";
import { relativeDay, time } from "../planner/dates";
import { wins } from "../planner/checkins";
import { href } from "../router";
import { GpsCard, Milestones } from "../components/Gps";
import { WinList } from "../components/Wins";
import { phone } from "../desktop";
import { DateField } from "../components/pickers";
import { Bar, Check, Choice, DraftArea, DraftInput, goalName, Icon, titleOf } from "../components/bits";

export const LABEL: Record<GoalStatus, string> = { active: "Active", later: "Later", done: "Done" };

export function GoalPage({ id }: { id: string }) {
  const s = useStore();
  const due = useId();
  const [newTask, setNewTask] = useState(false);
  const [planning, setPlanning] = useState(false);
  const g = s.goals.get(id);
  const tasks = useMemo(() => [...s.items.values()].filter((i) => i.goal === id && !i.deleted && i.kind === "task").sort((a, b) => Number(a.done) - Number(b.done) || (a.date ?? "9999").localeCompare(b.date ?? "9999") || a.rank - b.rank), [s.version, id]);
  if (!g || g.deleted) return <main className="page"><article><p className="dim">This goal was deleted.{phone ? "" : " Press Ctrl+Z to bring it back."}</p></article></main>;
  const w = goalWeek(id);
  const ifThen = planning || !!g.hurdle || !!g.plan;
  const full = g.status !== "active" && activeGoals().length >= MAX_ACTIVE;
  const shown = tasks.slice(0, 100), won = wins(id);
  return (
    <main className="page">
      <article className={`g-${g.colour}`}>
        <h1 className="sr t-large">{goalName(id)}</h1>
        <div>
          <DraftArea className="title t-large" label="Goal name" placeholder="Name your goal" focus={!g.name} value={g.name} save={(name) => editGoal(id, { name }, `${id}.name`)} />
          <section className="goal-box" aria-label="Progress">
            <div className="three">
              <div><div className="t-callout">Success looks like</div><DraftInput label="Success looks like" className="field" style={{ width: "100%", fontWeight: 600 }} placeholder="A result you can check" value={g.measure} save={(measure) => editGoal(id, { measure }, `${id}.measure`)} /></div>
              <div><label className="t-callout" style={{ display: "block" }} htmlFor={due}>Due{g.due && `, ${left(g.due)}`}</label><DateField id={due} value={g.due ?? ""} onChange={(d) => editGoal(id, { due: d || null })} /></div>
              <div><div className="t-callout row"><span className="grow">This week</span><span>{w.total ? `${w.done} of ${w.total} done` : "No tasks"}</span></div><div style={{ marginTop: "0.625rem" }}><Bar {...w} /></div></div>
            </div>
          </section>
          <div className="fields">
            <Choice label="Status" value={g.status} onChange={(v) => editGoal(id, { status: v as GoalStatus })} options={(["active", "later", "done"] as GoalStatus[]).filter((v) => v !== "active" || !full).map((v) => [v, LABEL[v]])} />
            <div><span className="lab" id={due + "c"}>Colour</span><div className="swatches" role="group" aria-labelledby={due + "c"}>{COLOURS.map((c) => <button key={c} type="button" className={`g-${c}`} aria-label={c[0].toUpperCase() + c.slice(1)} title={c} aria-pressed={g.colour === c} onClick={() => editGoal(id, { colour: c })}><i /></button>)}</div></div>
          </div>
          {full && <p className="t-callout dim" style={{ paddingTop: "0.5rem" }}>You already have {MAX_ACTIVE} active goals. Move one to Later or Done to make room for this one.</p>}
        </div>
        <GpsCard g={g} />
        <section aria-label="Why it matters"><div className="sect-head"><h2 className="t-title3">Why it matters</h2>{!ifThen && <button type="button" className="plain add-plan t-callout" onClick={() => setPlanning(true)}><Icon n="plus" size={12} />If-Then Plan</button>}</div>
          <DraftArea className="why" label="Why it matters" placeholder="What changes for you when this is done?" value={g.why} save={(why) => editGoal(id, { why }, `${id}.why`)} />
        </section>
        {ifThen && (
          <section aria-label="If-then plan"><div className="sect-head"><h2 className="t-title3">When something gets in the way</h2></div>
            <div className="if-then"><strong>If</strong><DraftArea className="why" label="If" placeholder="I get home late" focus={planning && !g.hurdle} value={g.hurdle ?? ""} save={(hurdle) => editGoal(id, { hurdle }, `${id}.hurdle`)} /></div>
            <div className="if-then"><strong>Then</strong><DraftArea className="why" label="Then" placeholder="I do 10 minutes before bed" value={g.plan ?? ""} save={(plan) => editGoal(id, { plan }, `${id}.plan`)} /></div>
          </section>
        )}
        <div className="two">
          <section aria-label="Milestones">
            <div className="sect-head"><h2 className="t-title3">Milestones</h2>{g.milestones.length > 0 && <span className="t-callout dim">{g.milestones.filter((m) => m.done).length} of {g.milestones.length}</span>}</div>
            <Milestones g={g} />
          </section>
          <section aria-label="Tasks">
            <div className="sect-head"><h2 className="t-title3">Tasks</h2>{tasks.length > 0 && <span className="t-callout dim">{tasks.filter((t) => t.done).length} of {tasks.length}</span>}</div>
            <ul>
              {shown.map((t) => (
                <li key={t.id} data-card className={`line${t.done ? " is-done" : ""}`}>
                  <Check i={t} onToggle={() => toggleDone(t.id)} />
                  <a className="grow" href={href({ page: "item", id: t.id, on: null })} style={{ fontWeight: 500, padding: "0.375rem 0.25rem", overflowWrap: "anywhere", ...(t.done ? { textDecoration: "line-through", color: "var(--label-2)" } : {}) }}>{titleOf(t)}</a>
                  <span className="t-callout dim">{t.date ? `${relativeDay(t.date)}${t.start === null ? "" : `, ${time(t.start)}`}` : "Unscheduled"}</span>
                </li>
              ))}
            </ul>
            {tasks.length > shown.length && <p className="dim t-callout">And {tasks.length - shown.length} more</p>}
            {newTask ? (
              <form onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget.elements.namedItem("t") as HTMLInputElement; if (f.value.trim()) addItem({ title: f.value.trim(), goal: id }); f.value = ""; }} style={{ paddingTop: "0.5rem" }}>
                <label className="quick"><Icon n="plus" size={14} /><span className="sr">New task</span><input name="t" type="text" autoFocus placeholder="New task" onBlur={(e) => !e.target.value && setNewTask(false)} /></label>
              </form>
            ) : <button type="button" className="plain" onClick={() => setNewTask(true)}><Icon n="plus" size={14} />Add Task</button>}
          </section>
        </div>
        {won.length > 0 && (
          <section aria-label="Wins">
            <div className="sect-head"><h2 className="t-title3">Wins</h2><span className="t-callout dim">{won.length}</span></div>
            <WinList list={won} />
          </section>
        )}
      </article>
    </main>
  );
}

import { useState } from "react";
import { addGoal, liveGoals, MAX_ACTIVE, moveGoal } from "../../data/actions";
import { store, useStore } from "../../data/store";
import type { GoalStatus } from "../../data/types";
import { Choice, DraftArea, goalName, Icon } from "../../components/bits";
import { Steps } from "../../components/Steps";
import { finish, isDone, lastDone, quarterNow, said, say, wins } from "../../planner/checkins";
import { AREAS, DREAMS, ODYSSEY, SKETCH } from "../../planner/compass";
import { addDays, brief, shortDate, today } from "../../planner/dates";
import { GPS, stepsDone } from "../../planner/gps";
import { back, go, href, swap } from "../../router";
import { toast } from "../../ui";

const Q_STEPS = ["Did each goal reach its finish line?", "What is true now that wasn’t 90 days ago?", "What must be true 90 days from now?"];
const REACHED = [["yes", "Yes"], ["partly", "Partly"], ["no", "No"]], REASONS = [["time", "Too Little Time"], ["nobody", "Nobody Checked"], ["want", "Stopped Wanting It"]];

/** Every 90 days: what became of each goal, and which ones come next. */
export function QuarterCheck({ step }: { step: number }) {
  useStore();
  const [date] = useState(quarterNow);
  // A goal that is moved to Done or Later here still belongs on the first page.
  const [then] = useState(() => liveGoals().filter((g) => g.status === "active").map((g) => g.id));
  const goals = liveGoals(), asked = goals.filter((g) => then.includes(g.id) || said("quarter", date, "reached", g.id));
  const pills = (q: string, id: string, list: string[][], label: string) => <div className="pills" role="group" aria-label={label}>{list.map(([k, t]) => <button key={k} type="button" aria-pressed={said("quarter", date, q, id) === k} onClick={() => say("quarter", date, q, said("quarter", date, q, id) === k ? "" : k, { key: id, goal: id })}>{t}</button>)}</div>;
  const put = (id: string, to: GoalStatus) => moveGoal(id, to, null) ? toast(`Moved “${goalName(id)}” to ${{ active: "Active", later: "Later", done: "Done" }[to]}`, true) : toast(`You already have ${MAX_ACTIVE} active goals. Move one to Later first.`);
  const sketch = SKETCH.map(([k, t]) => [t, said("life", "", `sketch-${k}`)]).filter(([, v]) => v), good = wins(undefined, addDays(date, -90), date);
  return (
    <Steps name="Quarterly Quests" steps={Q_STEPS} step={step} to={(n) => swap({ page: "check", kind: "quarter", step: n })} hint={step === 2 ? (good.length ? `You saved ${good.length} ${good.length === 1 ? "win" : "wins"} since ${shortDate(addDays(date, -90)).slice(4)}.` : null) : step >= 3 ? "To stay on track for your 3-Year Sketch. Pick up to three goals, and fill in the GPS card of each new one." : null}
      done={{ label: "Done", run: () => (store.settle(), finish("quarter", date), toast("Your quarter is set"), back()) }}>
      {step === 1 && (asked.length ? asked.map((g) => {
        const r = said("quarter", date, "reached", g.id), why = said("quarter", date, "reason", g.id);
        return (
          <section key={g.id} className={`q g-${g.colour}`} aria-label={goalName(g.id)}>
            <h2 className="t-title3 row"><span className="dot" /><a href={href({ page: "goal", id: g.id })}>{goalName(g.id)}</a></h2>
            {(g.measure || g.due) && <p className="dim">{["Finish line: " + (g.measure || "not set"), g.due && `by ${shortDate(g.due).slice(4)}`].filter(Boolean).join(", ")}</p>}
            {pills("reached", g.id, REACHED, `Did ${goalName(g.id)} reach its finish line`)}
            {(r === "partly" || r === "no") && <><p>What held it back?</p>{pills("reason", g.id, REASONS, `What held ${goalName(g.id)} back`)}</>}
            {r === "yes" && g.status !== "done" && <button type="button" className="btn fit" onClick={() => put(g.id, "done")}>Move It to Done</button>}
            {(r === "partly" || r === "no") && why === "want" && g.status === "active" && <button type="button" className="btn fit" onClick={() => put(g.id, "later")}>Move It to Later</button>}
            {(r === "partly" || r === "no") && why === "nobody" && <a className="btn fit" href={href({ page: "gps", id: g.id, step: 3 })}>Choose Who Checks</a>}
          </section>
        );
      }) : <p className="dim">You have no active goals to look back on. Go on to the next question.</p>)}
      {step === 2 && <DraftArea className="why inp tall" label={Q_STEPS[1]} placeholder="I can now…, I have…, I no longer…" value={said("quarter", date, "true")} save={(v) => say("quarter", date, "true", v)} />}
      {step >= 3 && <>
        {sketch.length ? <section className="q card" aria-label="Your 3-Year Sketch"><h2 className="t-title3">Your 3-Year Sketch</h2>{sketch.map(([t, v]) => <p key={t}><span className="t-callout dim sub">{t}</span>{v}</p>)}</section> : <p className="dim">You have no 3-Year Sketch yet. It’s the last step of your <a className="inline" href={href({ page: "check", kind: "life", step: 5 })}>Life Compass</a>, and you can go on without it.</p>}
        <DraftArea className="why inp tall" label={Q_STEPS[2]} placeholder="By then…" value={said("quarter", date, "must")} save={(v) => say("quarter", date, "must", v)} />
        <section className="q" aria-label="Goals for the next 90 days">
          <div className="sect-head"><h2 className="t-title3">Goals for the next 90 days</h2><span className="t-callout dim">{goals.filter((g) => g.status === "active").length} of {MAX_ACTIVE}</span></div>
          <ul>{goals.filter((g) => g.status !== "done").map((g) => (
            <li key={g.id} className={`line todo g-${g.colour}`} aria-label={goalName(g.id)}>
              <span className="dot" /><span className="grow"><b>{goalName(g.id)}</b><a className="inline t-callout" href={href({ page: "gps", id: g.id, step: 1 })}>GPS card, {stepsDone(g)} of {GPS.length}</a></span>
              <div className="segment" role="group" aria-label={`When to work on ${goalName(g.id)}`}><button type="button" aria-pressed={g.status === "active"} onClick={() => g.status !== "active" && put(g.id, "active")}>Now</button><button type="button" aria-pressed={g.status === "later"} onClick={() => g.status !== "later" && put(g.id, "later")}>Later</button></div>
            </li>))}</ul>
          <button type="button" className="plain" onClick={() => go({ page: "gps", id: addGoal().id, step: 1 })}><Icon n="plus" size={14} />Add Goal</button>
        </section>
      </>}
    </Steps>
  );
}

const L_STEPS = ["North Star", "Life areas", "Dreams", "Odyssey Plan", "3-Year Sketch"];
const L_HINTS = [
  "Which direction are you walking in? One sentence, with no date, number or job title.",
  "How is each one going, from 0 to 10? What do you want there, what don’t you want, and what feeling is behind it?",
  "What would you like? Take twenty minutes, and leave nothing out because it sounds silly.",
  "Where are you in five years?",
  "It’s three years from now, and it went well.",
];
const SCORES: [string, string][] = [["", "Score"], ...Array.from({ length: 11 }, (_, k): [string, string] => [String(10 - k), `${10 - k} of 10`])];
const Ask = ({ q, label, placeholder, area, tall }: { q: string; label: string; placeholder?: string; area?: string; tall?: boolean }) => (
  <div className="ask"><p aria-hidden className={area ? "t-callout dim" : "t-title3"}>{label}</p><DraftArea className={`why inp${tall ? " tall" : ""}`} label={area ? `${area}: ${label}` : label} placeholder={placeholder ?? ""} value={said("life", "", q, area)} save={(v) => say("life", "", q, v, { key: area ?? null })} /></div>
);

/** Once a year: the direction everything else hangs from. It is one lasting record, so each year starts from the last answers. */
export function LifeCheck({ step }: { step: number }) {
  useStore();
  const last = lastDone("life"), at = Math.min(step, 5);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Steps name="Life Compass" steps={L_STEPS} step={step} to={(n) => swap({ page: "check", kind: "life", step: n })} hint={<>{L_HINTS[at - 1]}{last && <><br />You last went through this on {shortDate(last)} {last.slice(0, 4)}. Still true?</>}</>}
      done={{ label: last ? "Still True" : "Done", run: () => {
        store.settle();
        // Each year's visit moves the date on. The answers stay.
        if (isDone("life", "")) say("life", "", "done", today());
        else finish("life", "");
        toast("Your compass is set");
        back();
      } }}>
      {at === 1 && <Ask q="north" label="Which direction are you walking in?" placeholder="I make useful things, and have time for the people around me" tall />}
      {at === 2 && <ul className="areas">{AREAS.map((a) => (
        <li key={a} className="q" aria-label={a}>
          <div className="row"><button type="button" className="fold grow" aria-expanded={open === a} onClick={() => setOpen(open === a ? null : a)}><Icon n={open === a ? "down" : "right"} size={14} /><b>{a}</b><span className="t-callout dim grow">{open === a ? "" : brief(said("life", "", "want", a), 40)}</span></button><Choice label={`${a}, score`} value={said("life", "", "score", a)} options={SCORES} onChange={(v) => say("life", "", "score", v, { key: a })} /></div>
          {open === a && <div className="stack-in inside"><Ask area={a} q="want" label="What do you want?" /><Ask area={a} q="dont" label="What don’t you want?" /><Ask area={a} q="feel" label="What feeling is behind it?" /></div>}
        </li>))}</ul>}
      {at === 3 && DREAMS.map(([k, t]) => <Ask key={k} q={`dream-${k}`} label={t} placeholder="One on each line" />)}
      {at === 4 && ODYSSEY.map(([k, t]) => <Ask key={k} q={`odyssey-${k}`} label={t} placeholder="In five years…" tall />)}
      {at === 5 && SKETCH.map(([k, t]) => <Ask key={k} q={`sketch-${k}`} label={t} />)}
      <p className="t-callout dim">{at === 4 ? "The Odyssey Plan comes from “Designing Your Life” by Bill Burnett and Dave Evans." : "Based on Ali Abdaal’s Life Compass."}</p>
    </Steps>
  );
}

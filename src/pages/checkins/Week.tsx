import { useState } from "react";
import { activeGoals, deleteItem, edit, goalWeek } from "../../data/actions";
import { store, useStore } from "../../data/store";
import type { Goal } from "../../data/types";
import { Bar, Choice, DraftArea, goalName, Icon, titleOf } from "../../components/bits";
import { AddBooked, Booked, GpsField } from "../../components/Gps";
import { Steps } from "../../components/Steps";
import { WinList } from "../../components/Wins";
import { addMove, dropMove, finish, leadOf, lightOf, LIGHTS, movesOf, said, say, weekToClose, wins } from "../../planner/checkins";
import { addDays, dayWord, duration, shortDate, today } from "../../planner/dates";
import { dayOf, firstEmpty, GPS, inOrder, type StepId } from "../../planner/gps";
import { dayLoad, occurrences } from "../../planner/select";
import { back, href, swap } from "../../router";
import { toast } from "../../ui";

const STEPS = ["How is each goal going?", "What worked this week?", "What didn’t work, and what fixes it?", "What’s the next move for each goal, and when?", "What will you drop?"];
const spoken = (w: string) => `${shortDate(w).slice(4)} to ${shortDate(addDays(w, 6)).slice(4)}`;
const Head = ({ g }: { g: Goal }) => <h2 className="t-title3 row"><span className="dot" /><a href={href({ page: "goal", id: g.id })}>{goalName(g.id)}</a></h2>;

function Going({ g, week }: { g: Goal; week: string }) {
  const w = goalWeek(g.id, week), moves = movesOf(week).filter((m) => m.goal === g.id), light = lightOf(week, g.id);
  return (
    <section className={`q g-${g.colour}`} aria-label={goalName(g.id)}>
      <Head g={g} />
      <div className="row"><span className="grow"><Bar {...w} /></span><span className="t-callout dim">{w.total ? `${w.done} of ${w.total} tasks done` : "No tasks"}</span></div>
      {moves.map((m) => <p key={m.item.id} className="t-callout"><b>{m.item.done ? "Done" : "Not done"}:</b> {titleOf(m.item)}</p>)}
      <div className="pills lights" role="group" aria-label={`How ${goalName(g.id)} is going`}>{LIGHTS.map(([k, name]) => <button key={k} type="button" className={k} aria-pressed={light === k} onClick={() => say("week", week, "light", light === k ? "" : k, { key: g.id, goal: g.id })}><span className="dot" />{name}</button>)}</div>
    </section>
  );
}

/** The step that is most likely the reason, open to be changed right here. */
function Fix({ g, week }: { g: Goal; week: string }) {
  const empty = firstEmpty(g), [first] = useState(empty?.id), at = (said("week", week, "fix", g.id) || first || "small") as StepId, step = GPS.find((s) => s.id === at)!;
  return (
    <section className={`q g-${g.colour}`} aria-label={goalName(g.id)}>
      <Head g={g} />
      <DraftArea className="why inp" label={`What got in the way of ${goalName(g.id)}`} placeholder="What got in the way?" value={said("week", week, "didnt", g.id)} save={(v) => say("week", week, "didnt", v, { key: g.id, goal: g.id })} />
      {empty && <p><b>{empty.empty(g)}.</b> <span className="dim">An empty step is the likeliest reason a goal stalls.</span></p>}
      <div className="fix">
        <Choice label="Change this step" value={at} options={GPS.map((s) => [s.id, s.name])} onChange={(v) => say("week", week, "fix", v, { key: g.id, goal: g.id })} />
        <h3>{step.ask}</h3>
        <GpsField key={at} g={g} step={at} />
      </div>
    </section>
  );
}

function Next({ g, week }: { g: Goal; week: string }) {
  const moves = movesOf(week).filter((m) => m.goal === g.id), lead = leadOf(week) === g.id, from = week < today() ? today() : week;
  const taken = new Set(moves.map((m) => m.item.id)), until = addDays(week, 6);
  const could = [...store.items.values()].filter((i) => i.goal === g.id && i.kind === "task" && !i.deleted && !i.done && !i.repeat && !taken.has(i.id) && (!i.date || i.date <= until)).sort((a, b) => (a.date ?? "0").localeCompare(b.date ?? "0") || a.rank - b.rank).slice(0, 4);
  const aim = inOrder(g.milestones.filter((m) => !m.done && m.title))[0];
  return (
    <section className={`q g-${g.colour}`} aria-label={goalName(g.id)}>
      <div className="row"><span className="grow"><Head g={g} /></span><button type="button" className="btn" aria-pressed={lead} onClick={() => say("week", week, "lead", lead ? "" : g.id)}>{lead && <Icon n="check" size={13} />}{lead ? "Leads the Week" : "Let It Lead"}</button></div>
      {aim && <p className="t-callout dim">Next milestone: {aim.title}{dayOf(aim) ? `, ${shortDate(dayOf(aim)!)}` : aim.week ? `, week of ${shortDate(aim.week).slice(4)}` : ""}</p>}
      {moves.length > 0 && <ul>{moves.map((m) => <Booked key={m.item.id} i={m.item} remove={() => dropMove(week, m)} />)}</ul>}
      {could.length > 0 && <div className="pills" role="group" aria-label="Pick one of its tasks">{could.map((i) => <button key={i.id} type="button" onClick={() => store.save([addMove(week, i, false), ...(!i.date || i.date < from ? [edit(i.id, { date: from })] : [])], { undo: "Picked" })}><Icon n="plus" size={12} />{titleOf(i)}</button>)}</div>}
      <AddBooked goal={g.id} day={from} label={`Next move for ${goalName(g.id)}`} placeholder={moves.length ? "Another one" : "The next thing that moves it forward"} added={(i) => store.save([addMove(week, i, true)], { undo: false })} />
    </section>
  );
}

const SHOWN = 12;
function Drop({ week }: { week: string }) {
  const [all, setAll] = useState(false);
  const keep = new Set([...movesOf(week).map((m) => m.item.id)]), active = new Set(activeGoals().map((g) => g.id)), now = today();
  const coming = occurrences(week < now ? now : week, addDays(week, 6)).filter((o) => !o.continued).map((o) => o.item);
  const late = [...store.items.values()].filter((i) => i.kind === "task" && !i.deleted && !i.done && i.date && (i.end ?? i.date) < now);
  // What serves no active goal comes first, because it is the easiest to let go.
  const list = [...new Set([...late, ...coming])].filter((i) => i.kind === "task" && !i.done && !keep.has(i.id)).sort((a, b) => Number(!!a.goal && active.has(a.goal)) - Number(!!b.goal && active.has(b.goal)) || a.date!.localeCompare(b.date!));
  const mins = Array.from({ length: 7 }, (_, k) => dayLoad(addDays(week, k))).reduce((a, b) => a + b, 0), shown = all ? list : list.slice(0, SHOWN);
  const act = (what: string, run: () => void) => () => (run(), toast(what, true));
  return (
    <section className="q" aria-label="Tasks that could go">
      <p>{duration(mins)} {mins === 1 ? "is" : "are"} planned for {spoken(week)}.</p>
      {list.length ? <ul>{shown.map((i) => (
        <li key={i.id} className="line todo" aria-label={titleOf(i)}>
          <span className="grow"><b>{titleOf(i)}</b><span className="t-sub dim sub">{goalName(i.goal)}, {dayWord(i.date!)}</span></span>
          <span className="acts">
            {!i.repeat && <button type="button" className="btn" onClick={act(`Moved “${titleOf(i)}” to Unscheduled`, () => store.save([edit(i.id, { date: null, start: null, end: null })], { undo: "Moved" }))}>Not This Week</button>}
            <button type="button" className="btn" onClick={act(`Dropped “${titleOf(i)}”`, () => deleteItem(i.id, null, "one"))}>Drop</button>
          </span>
        </li>))}</ul> : <p className="dim">Nothing else is planned. There’s nothing to drop.</p>}
      {list.length > shown.length && <button type="button" className="plain" onClick={() => setAll(true)}>Show {list.length - shown.length} More</button>}
    </section>
  );
}

/** Closes one week and books the next, on the goals' own cards. */
export function WeekCheck({ step }: { step: number }) {
  useStore();
  const [week] = useState(() => weekToClose()), next = addDays(week, 7), goals = activeGoals();
  const good = wins(undefined, week, addDays(week, 6)), off = goals.filter((g) => ["yellow", "red"].includes(lightOf(week, g.id)));
  const HINTS = [`The week of ${spoken(week)}. Green means on track. Yellow is off track with a plan, and red is off track without one.`, null, off.length ? "Change one step on the card, and leave the rest as it is." : null, `For ${spoken(next)}. One goal leads. Each move goes in your calendar, and the Daily Check-In brings it up as the day’s one thing.`, "Everything you keep takes time from the moves you just booked."];
  const none = <p className="dim">You have no active goals. <a className="inline" href="#/goals">Choose one on All Goals</a> and start here again.</p>;
  return (
    <Steps name="Weekly Reset" steps={STEPS} step={step} to={(n) => swap({ page: "check", kind: "week", step: n })} hint={HINTS[Math.min(step, 5) - 1]} done={{ label: "Done", run: () => (store.settle(), finish("week", week), toast("Your week is set"), back()) }}>
      {step === 1 && (goals.length ? goals.map((g) => <Going key={g.id} g={g} week={week} />) : none)}
      {step === 2 && <section className="q" aria-label="What worked">
        {good.length > 0 && <><h2 className="t-title3">Your wins</h2><WinList list={good} goals /></>}
        <DraftArea className="why inp tall" label="What worked this week?" placeholder="What would you do again?" value={said("week", week, "worked")} save={(v) => say("week", week, "worked", v)} />
      </section>}
      {step === 3 && (off.length ? off.map((g) => <Fix key={g.id} g={g} week={week} />) : <p className="dim">{goals.some((g) => lightOf(week, g.id)) ? "Every goal is on track, so there’s nothing to fix." : "Say how each goal is going first. The ones that are off track come up here."}</p>)}
      {step === 4 && (goals.length ? goals.map((g) => <Next key={g.id} g={g} week={next} />) : none)}
      {step >= 5 && <Drop week={next} />}
    </Steps>
  );
}

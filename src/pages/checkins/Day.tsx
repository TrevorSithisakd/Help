import { useId, useState } from "react";
import { activeGoals, addItem, deleteItem, edit, settleTo, toggleDone } from "../../data/actions";
import { store, useStore } from "../../data/store";
import type { Item } from "../../data/types";
import { Check, DraftInput, Extras, goalClass, goalName, Icon, titleOf } from "../../components/bits";
import { answer, checkDay, chooseOne, finish, offers, oneThing, said, say, sayEdit } from "../../planner/checkins";
import { addDays, dayWord, longDate, time } from "../../planner/dates";
import { parseQuick } from "../../planner/quickadd";
import { dayTasks } from "../../planner/select";
import { back, href } from "../../router";
import { liveGoals } from "../../data/actions";
import { toast } from "../../ui";

/** One task of the day: tick it, move it on, or let it go. */
function Line({ i, next }: { i: Item; next: string }) {
  const name = `“${titleOf(i)}”`;
  return (
    <li className={`line todo${i.done ? " is-done" : ""}`} aria-label={titleOf(i)}>
      <Check i={i} onToggle={() => toggleDone(i.id)} />
      <a className="grow" href={href({ page: "item", id: i.id, on: null })}><b>{titleOf(i)}</b><span className="meta t-sub dim"><Extras i={i} /></span></a>
      {!i.done && <span className="acts">
        <button type="button" className="btn" onClick={() => (settleTo([i.id], next), toast(`Moved ${name} to ${dayWord(next)}`, true))}>{dayWord(next) === "tomorrow" ? "Tomorrow" : "Today"}</button>
        <button type="button" className="btn" onClick={() => (deleteItem(i.id, null, "one"), toast(`Dropped ${name}`, true))}>Drop</button>
      </span>}
    </li>
  );
}

/** What the next day's one thing is, or what it could be. */
function One({ next }: { next: string }) {
  const [swapping, setSwapping] = useState(false);
  const [text, setText] = useState("");
  const chosen = answer("day", next, "one") ? oneThing(next) : null;
  const list = offers(next), i = chosen ?? list[0];
  const pick = (to: Item) => (setSwapping(false), chooseOne(next, to));
  const add = () => {
    const q = parseQuick(text, liveGoals());
    if (!q.title) return;
    const { mins, ...rest } = q;
    setText("");
    pick(addItem({ ...rest, ...(mins ? { mins } : {}), date: next }));
  };
  return (
    <>
      {i && (
        <div className={`goal-box one ${goalClass(i.goal)}`} role="group" aria-label={chosen ? "Chosen" : "Offered"}>
          {chosen && <Icon n="check" size={18} label="Chosen" />}
          <span className="grow"><b>{titleOf(i)}</b><span className="t-callout">{[goalName(i.goal), i.date === next ? i.start !== null && time(i.start) : i.date ? `planned for ${dayWord(i.date)}` : "no day yet"].filter(Boolean).join(", ")}</span></span>
          {!chosen && <button type="button" className="btn" onClick={() => pick(i)}>Yes</button>}
          <button type="button" className="btn" aria-expanded={swapping} onClick={() => setSwapping(!swapping)}>Swap</button>
        </div>
      )}
      {(swapping || !i) && (
        <div className="swap">
          <ul>{list.filter((o) => o.id !== i?.id).slice(0, 6).map((o) => <li key={o.id}><button type="button" className={`menu-item ${goalClass(o.goal)}`} onClick={() => pick(o)}><span className="dot" /><span className="grow">{titleOf(o)}</span><span className="t-callout dim">{o.date ? dayWord(o.date).replace(/^t/, "T").replace(/^y/, "Y") : "No day"}</span></button></li>)}</ul>
          <form onSubmit={(e) => (e.preventDefault(), add())}><div className="row"><label className="quick grow"><Icon n="plus" size={14} /><span className="sr">Something else</span><input type="text" value={text} placeholder="Something else, like “write intro 9am #app”" onChange={(e) => setText(e.target.value)} /></label><button type="submit" className="btn">Choose</button></div></form>
        </div>
      )}
    </>
  );
}

/** The Daily Check-In, all on one page. Question 3 alone is enough. */
export function DayCheck() {
  useStore();
  const id = useId();
  // Held still, so that it stays the same check-in when it turns 4 am.
  const [day] = useState(checkDay);
  const next = addDays(day, 1), move = oneThing(day), goal = move?.goal ? store.goals.get(move.goal) : null;
  const t = dayTasks(day), rest = [...t.open, ...t.done].filter((i) => i.id !== move?.id).sort((a, b) => (a.start ?? -1) - (b.start ?? -1) || a.rank - b.rank);
  const win = answer("day", day, "win"), under = win ? win.goal : (move?.goal ?? null), small = said("day", day, "small") === move?.id && !!move?.done;
  const save = (text: string, goal = under) => say("day", day, "win", text, { goal });
  return (
    <main className="page steps"><article>
      <div>
        <h1 className="t-large">Daily Check-In</h1>
        <p className="dim">{longDate(day)}, about 2 minutes</p>
      </div>
      <section className="q" aria-label="Today’s move">
        <h2 className="t-title3">{move ? "Did today’s move happen?" : "What did you get done today?"}</h2>
        {move && (
          <div className={`goal-box one ${goalClass(move.goal)}`} role="group" aria-label={titleOf(move)}>
            <Check i={move} onToggle={() => toggleDone(move.id)} />
            <span className="grow"><b>{titleOf(move)}</b><span className="t-callout">{goalName(move.goal)}{small && ", the smallest version"}</span></span>
            {!move.done && <button type="button" className="btn" onClick={() => (settleTo([move.id], next), toast(`Moved “${titleOf(move)}” to ${dayWord(next)}`, true))}>{dayWord(next) === "tomorrow" ? "Tomorrow" : "Today"}</button>}
          </div>
        )}
        {move && !move.done && goal?.small && (
          <p className="row bad-day"><span className="grow dim">Bad day? “{goal.small}” counts too.</span><button type="button" className="btn" onClick={() => store.save([edit(move.id, { done: true, doneAt: new Date().toISOString() }), sayEdit("day", day, "small", move.id, { goal: move.goal })], { undo: "Marked done" })}>I Did That</button></p>
        )}
        {rest.length > 0 && <ul>{rest.map((i) => <Line key={i.id} i={i} next={next} />)}</ul>}
        {!move && !rest.length && <p className="dim">Nothing was planned for this day.</p>}
      </section>
      <section className="q" aria-label="What went well">
        <h2 className="t-title3"><label htmlFor={id}>What went well today?</label></h2>
        <DraftInput id={id} label="What went well today?" className="inp" placeholder="One line is enough" value={win?.text ?? ""} save={(v) => save(v)} />
        <div className="pills" role="group" aria-label="Save it under">
          {[...activeGoals().map((g) => g.id), null].map((g) => <button key={g ?? "none"} type="button" className={goalClass(g)} aria-pressed={under === g} onClick={() => (store.settle(), store.save([sayEdit("day", day, "win", said("day", day, "win"), { goal: g })], { undo: false }))}><span className="dot" />{goalName(g)}</button>)}
        </div>
      </section>
      <section className="q" aria-label="The one thing">
        <h2 className="t-title3">What’s {dayWord(next) === "tomorrow" ? "tomorrow" : "today"}’s one thing?</h2>
        <One next={next} />
      </section>
      <div className="row foot"><button type="button" className="btn main" onClick={() => (store.settle(), finish("day", day), toast("Checked in"), back())}>Done</button><span className="dim">You can leave anything blank. The last question alone is a full check-in.</span></div>
    </article></main>
  );
}

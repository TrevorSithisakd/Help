import type { Goal, Milestone } from "../data/types";
import { store } from "../data/store";
import { goalWeek } from "../data/actions";
import { dayWord, shortDate, today, weekOf } from "./dates";
import { titleOf } from "../components/bits";

/** Under this, either number means the plan has to change. */
export const SURE = 80;
export type StepId = "what" | "why" | "keep" | "moves" | "small" | "sure" | "ifthen" | "progress" | "when" | "who";
export type Part = "Goal" | "Plan" | "System";
/** What is coming up for a goal: every open task or event with a day that hasn't passed, and anything that repeats. */
export const booked = (id: string) =>
  [...store.items.values()].filter((i) => i.goal === id && !i.deleted && i.date && ((!i.done && i.date >= today()) || (i.repeat && !i.next && (!i.until || i.until >= today())))).sort((a, b) => (a.date! === b.date! ? (a.start ?? 1440) - (b.start ?? 1440) : a.date! < b.date! ? -1 : 1));
/** The day a milestone is for. One that an older version moved to another week has only that week left. */
export const dayOf = (m: Milestone) => (m.date && weekOf(m.date) === m.week ? m.date : null);
/** In order: by day, and by the start of the week without one. */
export const inOrder = (list: Milestone[]) => [...list].sort((a, b) => (dayOf(a) ?? a.week ?? "9999").localeCompare(dayOf(b) ?? b.week ?? "9999"));
/** A day is late once it has passed, and a week once it is over. */
export const isLate = (m: Milestone) => !m.done && !!m.week && (dayOf(m) ? dayOf(m)! < today() : m.week < weekOf(today()));

const moves = (g: Goal) => g.milestones.filter((m) => m.title.trim());
type Step = { id: StepId; part: Part; /** On the card */ name: string; ask: string; /** What is wrong while it is empty */ empty: (g: Goal) => string; /** What the card says. Nothing while the step still needs something */ says: (g: Goal) => string };
/** Goal, Plan, System: the ten steps every goal goes through. Based on Ali Abdaal's GPS method. */
export const GPS: Step[] = [
  { id: "what", part: "Goal", name: "What and when", ask: "What is it, with a number and a date?", empty: (g) => (g.measure ? "It has no date" : "It has no result you can check"), says: (g) => (g.name && g.measure && g.due ? `${g.measure}, ${shortDate(g.due).slice(4)}` : "") },
  { id: "why", part: "Goal", name: "Why", ask: "Why do you want it?", empty: () => "It doesn’t say why you want it", says: (g) => g.why },
  { id: "keep", part: "Goal", name: "Won’t give up", ask: "What won’t you give up for it?", empty: () => "It doesn’t say what you won’t give up", says: (g) => g.keep ?? "" },
  { id: "moves", part: "Plan", name: "Milestones", ask: "What three to five milestones get you there?", empty: (g) => (moves(g).length ? "It has fewer than three milestones" : "It has no milestones"), says: (g) => (moves(g).length >= 3 ? `${moves(g).filter((m) => m.done).length} of ${moves(g).length} done` : "") },
  { id: "small", part: "Plan", name: "Bad day", ask: "What’s the smallest version for a bad day?", empty: () => "It has no version for a bad day", says: (g) => g.small ?? "" },
  { id: "sure", part: "Plan", name: "How sure", ask: "How sure are you?", empty: (g) => (g.works === null || g.doIt === null ? "You haven’t said how sure you are" : "You’re under 80% sure, so the plan has to change"), says: (g) => (Math.min(g.works ?? 0, g.doIt ?? 0) >= SURE ? `${g.works}% it works, ${g.doIt}% you’ll do it` : "") },
  { id: "ifthen", part: "Plan", name: "If, then", ask: "What could stop you, and what will you do then?", empty: () => "It has no plan for when something gets in the way", says: (g) => (g.hurdle && g.plan ? `If ${g.hurdle}, then ${g.plan}` : "") },
  { id: "progress", part: "System", name: "Progress", ask: "How will you see progress?", empty: () => "It has no tasks or milestones to count", says: (g) => { const w = goalWeek(g.id); return w.total ? `${w.done} of ${w.total} tasks this week` : moves(g).length ? "Counted by milestones" : ""; } },
  { id: "when", part: "System", name: "In your calendar", ask: "When is it in your calendar?", empty: () => "Nothing is in your calendar for it", says: (g) => { const i = booked(g.id)[0]; return i ? `${titleOf(i)}, ${i.date! < today() ? "repeats" : dayWord(i.date!)}` : ""; } },
  { id: "who", part: "System", name: "Who checks", ask: "Who checks it, and when?", empty: (g) => (g.checker ? "It doesn’t say when it’s checked" : "Nobody checks this goal"), says: (g) => (g.checker && g.checkWhen ? `${g.checker}, ${g.checkWhen}` : "") },
];
export const PARTS: Part[] = ["Goal", "Plan", "System"];
export const stepsDone = (g: Goal) => GPS.filter((s) => s.says(g)).length;
/** The first step that still needs something. It is the likeliest reason a goal stalls. */
export const firstEmpty = (g: Goal) => GPS.find((s) => !s.says(g)) ?? null;

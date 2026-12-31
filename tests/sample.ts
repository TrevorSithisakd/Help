import type { Goal, Item } from "../src/data/types";

/** Made-up data. "Now" is Wednesday 6 January 2027, 12:40 pm in Sydney. */
export const NOW = "2027-01-06T12:40:00+11:00";
export const GOALS: Partial<Goal>[] = [
  { id: "app", name: "Launch portfolio app", colour: "blue", measure: "10 people use it", due: "2027-03-31", why: "I want to show what I can build, and learn what people actually need.",
    milestones: [{ id: "m1", title: "README finished", week: "2027-01-04", done: false }, { id: "m2", title: "First version online", week: "2027-01-18", done: false }, { id: "m0", title: "Pick the idea", week: "2026-12-28", done: true }] },
  { id: "stats", name: "Pass statistics", colour: "purple", measure: "75% in the final exam", due: "2027-02-19", milestones: [{ id: "m3", title: "Assignment handed in", week: "2027-01-04", done: false }] },
  { id: "climb", name: "Climb a V5", colour: "green", measure: "One V5, no falls", due: "2027-06-30" },
];
const t = (id: string, title: string, date: string | null, start: number | null, mins: number, goal: string | null = null, more: Partial<Item> = {}): Partial<Item> => ({ id, title, date: date && `2027-01-${date}`, start: start === null ? null : start * 60, mins, goal, ...more });
const e = (...a: Parameters<typeof t>) => ({ ...t(...a), kind: "event" as const });
const done = { done: true, doneAt: "2027-01-05T00:00:00Z" };
export const ITEMS: Partial<Item>[] = [
  e("lec1", "Lecture", "04", 9, 120, "stats"), t("review", "Review notes", "04", 11.5, 60, "stats", done), e("team", "Team meeting", "04", 13, 60), t("repo", "Set up repo", "04", 15, 60, "app", done),
  t("shop", "Grocery run", "04", 17.5, 45, null, done), t("core", "Core workout", "04", 19, 30, "climb", done),
  e("tut", "Tutorial", "05", 10, 60, "stats"), e("design", "Design review", "05", 13, 90), t("ex", "Exercises", "05", 15, 45, "stats", done), t("phone", "Phone bill", "05", 16, 30), t("wash", "Laundry", "05", 18, 30, null, done),
  t("stamps", "Buy stamps", "06", null, 15), t("plants", "Water plants", "06", 8, 30, null, done), e("stand", "Stand-up", "06", 9, 30),
  t("readme", "Finish project README", "06", 10, 90, "app", {
    energy: "medium", doneWhen: "Someone new can install it",
    notes: "<p>Keep it short enough to read in two minutes. Start with what the project does, then how to run it.</p><h2>What people ask most</h2><ul><li><p>Which version of Node do I need?</p></li><li><p>Where do my settings go?</p></li><li><p>How do I <strong>reset</strong> the database?</p></li></ul>",
    subtasks: [["Write the summary", 1], ["Add install steps", 1], ["Add two screenshots", 0], ["List known issues", 0], ["Ask a friend to follow it", 0]].map(([title, d], k) => ({ id: `s${k}`, title: title as string, done: !!d })),
    links: [{ id: "l1", url: "https://www.makeareadme.com/", title: "Make a README" }, { id: "l2", url: "https://www.markdownguide.org/", title: "Markdown guide" }],
  }),
  e("lec2", "Lecture", "06", 14, 120, "stats"), t("tutor", "Email tutor", "06", 16, 30, "stats"), t("climb1", "Climbing session", "06", 18, 90, "climb"),
  e("work", "Workshop", "07", 10, 180), e("study", "Study group", "07", 10.75, 105, "stats"), t("bank", "Call the bank", "07", 11.5, 60), t("bug", "Fix login bug", "07", 16, 60, "app"),
  e("due", "Assignment due", "08", null, 60, "stats"), e("lec3", "Lecture", "08", 9, 90, "stats"), t("submit", "Submit assignment", "08", 14, 90, "stats"),
  t("climb2", "Climbing session", "09", 10, 120, "climb"), t("clean", "Clean kitchen", "09", 14, 60),
  e("meal", "Meal prep", "10", 16, 90), t("plan", "Plan week", "10", 18, 30),
  t("post", "Write launch post", null, null, 60, "app"), t("ch4", "Read chapter 4", null, null, 45, "stats"), t("parcel", "Return parcel", null, null, 30), t("dentist", "Book dentist", null, null, 15),
  e("mk1", "Lecture", "11", 9, 120, "stats"), t("sq", "Squat practice", "12", 18, 60, "climb"), t("shots", "Take screenshots", "13", 10, 60, "app"), e("dinner", "Dinner with Sam", "15", 19, 120),
  e("trip", "Coast trip", "22", null, 60, null, { end: "2027-01-24" }), t("mock", "Mock exam", "19", 9, 120, "stats"), t("deploy", "Put version one online", "20", 13, 120, "app"), e("bday", "Birthday lunch", "30", 12, 120),
];

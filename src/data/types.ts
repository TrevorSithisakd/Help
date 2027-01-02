export type Freq = "day" | "week" | "month" | "year";
export type Repeat = { freq: Freq; every: number; /** Day of month the series started on, so 31 Jan goes to 28 Feb then 31 Mar. */ day?: number };
export type Energy = "low" | "medium" | "high";
export type Importance = "low" | "normal" | "high";
export type Subtask = { id: string; title: string; done: boolean };
export type Link = { id: string; url: string; title: string };
export type Milestone = { id: string; title: string; /** Monday of its week */ week: string | null; /** The day itself, once one was chosen. Read it with `dayOf` */ date?: string | null; done: boolean };

/** A task or an event. Dates are local "YYYY-MM-DD" and times are minutes after midnight, so 9 am stays 9 am across clock changes. */
export type Item = {
  id: string;
  kind: "task" | "event";
  title: string;
  goal: string | null;
  date: string | null;
  /** Last day of an all-day item that covers several days */
  end: string | null;
  start: number | null;
  mins: number;
  done: boolean;
  doneAt: string | null;
  energy: Energy | null;
  /** Empty on anything saved before this existed, which means normal */
  importance: Importance | null;
  /** Minutes before the start to remind the person. Empty follows the importance, and an empty list means never. */
  alerts: number[] | null;
  doneWhen: string;
  notes: string;
  rank: number;
  repeat: Repeat | null;
  /** How many times a task was given a new day after its day had passed. Empty means never. */
  moved: number | null;
  /** Last day a repeating event may fall on */
  until: string | null;
  /** Days removed from a repeating event. On a deleted repeating task, its own day, which means later ones still come. A second day means that it was skipped only then, once it had been missed. */
  skip: string[];
  /** The next copy of a repeating task, made when its day arrived */
  next: string | null;
  /** On each part of a split task, the id of the first part, which keeps the notes, subtasks and links for all of them */
  part: string | null;
  subtasks: Subtask[];
  links: Link[];
  created: string;
  deleted: boolean;
};

export type GoalStatus = "active" | "later" | "done";
export type Colour = "blue" | "purple" | "green" | "orange" | "pink" | "teal";
export type Goal = {
  id: string;
  name: string;
  colour: Colour;
  measure: string;
  due: string | null;
  why: string;
  /** The if-then plan: what may get in the way, and what to do then. Empty on anything saved before this existed. */
  hurdle: string | null;
  plan: string | null;
  /** The rest of the goal's GPS card (src/planner/gps.ts). Empty on anything saved before this existed. */
  /** What the person won't give up for it */
  keep: string | null;
  /** The smallest version of a move, for a bad day */
  small: string | null;
  /** How sure the person is, out of 100, that the plan works and that they will do it */
  works: number | null;
  doIt: number | null;
  /** Who checks this goal, and when, in the person's own words */
  checker: string | null;
  checkWhen: string | null;
  status: GoalStatus;
  milestones: Milestone[];
  rank: number;
  created: string;
  deleted: boolean;
};

export type Theme = "system" | "light" | "dark";
export type TextSize = "default" | "large" | "larger";
/** One record, "me". Theme, text size, whether to notify and adding from anywhere suit one device, so they never sync. */
export type Settings = { id: string; name: string; /** A small square picture, kept as a data: address */ photo: string | null; theme: Theme; textSize: TextSize; /** Whether this device notifies. Each device has its own answer. */ notify: boolean; /** The morning summary, and its time in minutes after midnight */ summary: boolean; morning: number; /** The usual reminders for each importance, where the person has changed them */ alerts: Partial<Record<Importance, number[]>> | null; /** Whether ordinary reminders wait at night, and from when until when, in minutes after midnight */ quiet: boolean; quietFrom: number; quietTo: number; /** The Daily Check-In, and when it is due, in minutes after midnight */ daily: boolean; evening: number; /** The Weekly Reset, its day (0 is Monday) and its time */ weekly: boolean; resetDay: number; resetAt: number; /** The most minutes a day should hold. 0 means no limit. */ limit: number; /** On Windows: a shortcut that opens a small box over any program, its keys, and whether Help starts with Windows */ anywhere: boolean; keys: string; startup: boolean; deleted: boolean };

export type Kind = "day" | "week" | "quarter" | "life";
/** One answer in a check-in. Its id is made from the fields that say what it answers, so two devices answering the same question write one record. */
export type Answer = {
  id: string;
  kind: Kind;
  /** The day, the Monday of the week, or the day the quarter's check-in began. Empty for the Life Compass, which is one lasting record. */
  date: string;
  /** Which question */
  q: string;
  /** What it is about when a question has several answers: a goal, a life area or a task */
  key: string | null;
  goal: string | null;
  text: string;
  deleted: boolean;
};

export type Tables = { items: Item; goals: Goal; settings: Settings; answers: Answer };
export type Table = keyof Tables;

/** One field of one record changing. Replaying these in order rebuilds the database. */
export type Change = { seq: number; at: string; device: string; tbl: Table; row: string; field: string; value: string };

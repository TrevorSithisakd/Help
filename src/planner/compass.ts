/** What the Life Compass asks. Each pair is the name an answer is kept under, and the words on screen. */
export const AREAS = ["Health", "Work", "Money", "Learning", "Family", "Friends", "Love", "Joy"];
export const DREAMS = [["have", "Have"], ["do", "Do"], ["achieve", "Achieve"], ["try", "Try"], ["learn", "Learn"], ["visit", "Visit"]];
export const ODYSSEY = [["same", "If nothing changes"], ["other", "On a completely different path"], ["free", "If money and opinions didn’t matter"]];
export const SKETCH = [["live", "Where do you live?"], ["people", "Who is around you?"], ["health", "How is your health?"], ["work", "What is your work?"]];
/** Everything the Life Compass asks, for the export. */
export const COMPASS: [string, string, string?][] = [["North Star", "north"], ...AREAS.flatMap((a): [string, string, string][] => [[`${a}, score`, "score", a], [`${a}, want`, "want", a], [`${a}, don’t want`, "dont", a], [`${a}, feeling`, "feel", a]]), ...[["dream", "Dream", DREAMS], ["odyssey", "Odyssey Plan", ODYSSEY], ["sketch", "3-Year Sketch", SKETCH]].flatMap(([q, name, list]) => (list as string[][]).map(([k, t]): [string, string] => [`${name}: ${t}`, `${q}-${k}`]))];


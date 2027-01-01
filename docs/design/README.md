# Design

Everything shown is sample data. These are pictures of the design, not the app.

| Screen | What it settles |
| --- | --- |
| [Week](week.png) | Today's column is wide and shows free time. Goals, month and unscheduled tasks sit in the sidebar |
| [Day](day.png) | Timeline beside the day's tasks: Overdue, Today and Done |
| [Card page](card.png) | Goal section first, then fields, notes, subtasks and links |
| [Goal page](goal.png) | Success measure, due date, why it matters, milestones and tasks |

The owner approved these on 31 December 2026. The month view, dark mode and empty screens were designed during the build. Pictures of the built screens, with the score each was given for check D10, are in [tests/screens](../../tests/screens).

The build differs from these pictures in one way: an hour is 44 px tall instead of 40, so that a half-hour block is big enough to click (check D2).

## Values

- **Text:** Inter. Body 13/16, large title 26/32, section title 15/20, small text 11/14. Nothing under 10.
- **Controls:** 28 high or more, never under 20.
- **Colours:** main actions `#0071ec`, now line and overdue `#de332a` / `#c4281f`. Goals so far: blue `#0071ec`, purple `#6155f5`, green `#248a3d`. No goal: `#6e6e73`.
- **Shapes:** tasks and events are the same soft fill. A circle to tick marks a task, and a bar marks an event, so colour is never the only signal. The owner chose this on 1 January 2027 over outlined tasks, which looked harsh. The pictures above still show the outlines.
- **Icons:** drawn in the Lucide style.

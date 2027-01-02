# Build 1 checks

**Status: approved by the owner on 31 December 2026 and locked.** Changing, loosening or skipping a check needs the owner's yes.

**Changed since:** T7, on 31 December 2026 at the owner's request. It used to add the next copy when a task was completed. F2 and F6, on the same day with the owner's yes, so the Windows app can update itself. All network code used to be banned; now one updater file may use it. F2 and F6 again on the same day, with the owner's yes, so the app can also sync with the owner's paired phone over the local network. One file may do that. F2 on 1 January 2027, with the owner's yes, so the app can sync away from home through its own server, once the person turns that on. The server only ever gets locked changes. F2 on 2 January 2027, with the owner's yes, so reminders can go to a Discord channel while every device is off, once the person turns that on. For that alone, the server can read the titles and times of coming reminders.

Build 1 is done when `npm run check` reports 46 passed, 0 failed and 0 skipped, twice in a row on an empty database, and the owner's 5 Windows checks pass.

## Foundations

| ID | Check | Passes when |
| --- | --- | --- |
| F1 | Builds cleanly | Install, type check and build finish with 0 errors |
| F2 | Works offline | With the network blocked, every page loads and the app makes 0 outside requests, except looking for updates on its own GitHub page, syncing with the owner's paired device on the same network, and, only when the person has turned it on, syncing locked changes through the app's own sync server and, only when the person has turned it on, sending the titles and times of coming reminders to the app's own server, which posts them to a Discord channel they chose |
| F3 | Data survives a restart | A task, an event, a goal and a page come back with every field identical |
| F4 | Every change is logged | Replaying the change log into an empty database gives identical records |
| F5 | Deletes are safe | A deleted item disappears everywhere, Undo restores it, and the record is marked, not erased |
| F6 | No AI | A search of the code and its packages finds 0 model calls |
| F7 | Stays fast | With 5,000 tasks and 1,000 events, the week opens in under 500 ms and search answers in under 100 ms |

## Tasks in the calendar

| ID | Check | Passes when |
| --- | --- | --- |
| T1 | Add a task | Typing a title with no date and pressing Enter puts it in Unscheduled |
| T2 | Quick add | 12 of 12 sample phrases are read correctly. "gym tomorrow 6pm #climb" gives the title, date, time and goal |
| T3 | Complete and undo | A ticked task moves to Done in its Day view, and unticking returns it to its old place |
| T4 | Right list | 20 of 20 sample tasks appear in the correct place: Overdue, Today or Done in the Day view, or Unscheduled in the sidebar |
| T5 | Reorder | A dragged order is still there after a restart |
| T6 | Filter | Goal, energy and length filters return exactly the expected tasks, alone and combined |
| T7 | Repeat | A repeating task is added once on each day it is due, including month ends, whether or not the last one was finished. Completing one adds nothing |
| T8 | Subtasks | Ticking 2 of 5 shows 2/5 on the closed card |

## Goals

| ID | Check | Passes when |
| --- | --- | --- |
| G1 | Always in view | Up to three active goals show in the sidebar on every page, each with this week's progress |
| G2 | Card links to its goal | A card shows its goal and this week's milestone, and one click opens the goal page |
| G3 | Progress is right | Finishing, moving or deleting a task updates its goal's count everywhere, in 10 of 10 sample changes |
| G4 | No goal is clear | Work without a goal is grey and labelled "No goal", and can be given one from its card |

## Calendar

| ID | Check | Passes when |
| --- | --- | --- |
| C1 | Three views agree | 15 sample items show the right date and time in day, week and month |
| C2 | Create by dragging | Dragging over empty time creates an event with those times, to the nearest 15 minutes |
| C3 | Move and resize | The saved start and end match where the block was dropped |
| C4 | Schedule a task | Dragging a task onto the grid adds a time block and doesn't copy the task |
| C5 | Overlaps | Three overlapping items, including three with the same start time, keep every title visible |
| C6 | Repeating events | Editing "this one", "this and later" or "all" changes only those events |
| C7 | All-day and multi-day | Each appears in the all-day row on every day it covers |
| C8 | Clock changes | A weekly 9 am event stays at 9 am across daylight saving, tested in Sydney and New York |
| C9 | Shortcuts | Keys jump to today, move by a period and switch views |

## Card pages

| ID | Check | Passes when |
| --- | --- | --- |
| P1 | Closed card | It shows the title, time and goal when there is room, and always the title and goal colour, and shows an icon only when that content exists |
| P2 | Opens as a page | The same page opens from the grid, the Day view's task list and Unscheduled, and Back returns to the same scroll position |
| P3 | Free text | Headings, bullets, checklists, bold text and links are identical after a restart |
| P4 | Links | A pasted address becomes a link with an editable title, and unsafe address types are refused |
| P5 | Goals on cards | Renaming, recolouring or deleting a goal updates every card that serves it, and deleting one never deletes its tasks |
| P6 | Saves as you type | Closing the app 1 second after typing loses nothing |
| P7 | Event pages | An event has the same goal, notes and links as a task |
| P8 | Search | It finds a word in a title, a page body and a goal |

## Apple design

| ID | Check | Passes when |
| --- | --- | --- |
| D1 | Text styles | Every piece of text matches one of Apple's Mac text styles, and none is under 10 pt |
| D2 | Control size | Standard controls are at least 28 by 28 pt, and none is under 20 by 20 |
| D3 | Contrast | An automated accessibility scan finds 0 problems in light and dark |
| D4 | One palette | Every colour comes from the shared palette file, with 0 loose values elsewhere |
| D5 | Glass effect | It appears only on the sidebar, toolbar, menus and pop-ups |
| D6 | Less motion | With reduced motion on, nothing slides, scales or bounces |
| D7 | Keyboard only | A task can be created, scheduled, edited, completed and deleted without a mouse, with focus always visible |
| D8 | Not colour alone | Every state also has an icon, a label or a shape |
| D9 | Any size | At three window sizes and at 200% text, no text is cut off or overlaps |
| D10 | Looks right | Screenshots of 5 screens (day, week, month, card and goal) in light and dark each score at least 9 of 10 |

D10 gives one point each for: clear title, one obvious main action, even spacing, aligned edges, consistent corners, consistent icons, calm use of colour, readable hierarchy, helpful empty states, and nothing decorative without a purpose. The owner's own look has the final say.

## The owner's checks on Windows

- [ ] W1: the installer runs and the app opens
- [ ] W2: data is still there after restarting the PC
- [ ] W3: everything works with Wi-Fi off
- [ ] W4: text, window buttons and scrolling feel right on screen
- [ ] W5: three real days planned in it, with anything annoying written down

## Not in Build 1

Projects, notifications, check-ins and AI. Sync came later, and is tested by S1 onwards in `tests/8-sync.spec.ts`.

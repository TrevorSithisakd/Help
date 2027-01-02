# Working on this app

A local-first planner centred on goals. Build 1 is the calendar with its tasks, goals and card pages. It has no AI. A phone app for Android is built from the same code. The app uses the network for four things only: looking for updates on this repository's releases page, syncing with the paired phone on the same Wi-Fi, and, once the person turns each one on, syncing locked changes through the app's own server, and handing that server the coming reminders for Discord.

## Before you start

- Run `scripts/get-apple-design-skill.sh` to fetch the Apple design skill. It isn't stored here because it contains Apple's guideline text.
- Read `docs/checks.md` (what done means) and `docs/design/README.md` (what it looks like).

## Rules

- `docs/checks.md` is locked once the owner approves it. Never change, loosen or skip a check without the owner's yes.
- Work on a branch. `main` only gets app code that passes every check.
- `build-1` is the branch that releases. Once a release has passed all its jobs, push that same commit to `main` as the last step (the owner asked for this after every release). Nothing builds from `main`.
- Take the first failing check, fix the app, and re-run only that check. When a group passes, re-run the earlier groups.
- After five failed fixes on one check, stop and ask the owner.
- This repository is public. Never commit a personal database, real tasks, names, documents or keys. Sample data only.

## Product decisions

- There is no separate to-do page. The Day view lists that day's tasks, and tasks with no date sit under Unscheduled in the sidebar.
- Add sits at the top of Unscheduled, not in the toolbar. A stand-in shows in the toolbar only while the sidebar is hidden.
- Goals are dragged between Active, Later and Done on the All Goals page. A fourth active goal is refused.
- Settings is a list of short pages (the owner picked this on 2 January 2027, because one long page got too long): General (picture, name, theme, text size), Planning (daily limit, check-in times), Notifications, Quick Add, Sync and Backup. Each line in the list says how that page is set now. The PC shows the list beside the page, the phone opens one at a time (`PARTS` in `src/pages/SettingsPage.tsx`, `#/settings/sync`). A new setting goes on one of these pages. Accounts and Google Calendar come there later; do not show them before they work.
- Clicking the calendar starts a task and dragging starts an event, and the small card (`src/components/Draft.tsx`) switches between the two. Without a name it adds nothing.
- A card is deleted without opening it by right-click (press and hold on the phone), or with Delete or Backspace while it has the focus (`src/components/CardMenu.tsx`).
- Dates, times and choices use the app's own pop-ups (`src/components/pickers.tsx`, and `base-select` for lists), never the system's. Times and lengths can also be typed freely (`src/planner/typed.ts`).
- An end time is never stored. It is the start plus the length, and setting an end changes the length.
- There are no tags. Work belongs to a goal, or shows as "No goal" in grey.
- Up to three active goals show at the top of the sidebar on every page.
- Every card opens as a full page, and its goal section links to the goal page.
- Every change goes through one save path that also writes a change log, so sync can be added later.
- Every goal has one GPS card, and every check-in works on that card. Check-ins never ask for something that has no place on it. The screens don't say whose method it is (the owner asked for that). The credit is in the README.
- The "Goals" heading in the sidebar opens All Goals, like the link under the goals.
- Order set by the owner: the desktop planner, the Android app and same-Wi-Fi sync come first, without AI. AI comes later. Syncing away from home goes through a server on Cloudflare that can't read anything.

## App icon

- A compass needle on white, in the app's own purple and blue. The owner picked it on 2 January 2027. The drawings are in `src-tauri/icons/source/`. After changing one, run `npx tauri icon src-tauri/icons/source/icon.json -o /tmp/icons` and copy the six files that `src-tauri/icons/` holds.
- Android gets its own layers from the same `icon.json`, with a one-colour one for phones that tint their icons. `scripts/ic_reminder.xml` is the same compass for the status bar.

## Phone layout

- `src/phone/` holds what only the phone has: Today, the tabs, the Add sheet and search. The other pages are shared, with a `.phone` block at the end of `src/design/styles.css`.
- A finger drags after press and hold (`whenHeld` in `src/components/drag.ts`), so that a swipe still scrolls.
- `tests/9-phone.spec.ts` covers it. `tests/android.mjs` runs the real app on an emulator in GitHub Actions.

## Notifications

- `plan()` in `src/remind.ts` works out everything to announce in the next 30 days: a morning summary, and reminders by importance (`src/planner/alerts.ts`) or the item's own. The device keeps that list, so notifications arrive with the app closed. The list is replaced after every change.
- The morning summary lists the whole day. When that is more than fits (`ROOM` in `src/remind.ts`), the most important stays, in the order of the day, and the last line counts the rest (the owner asked for importance, not time).
- Android: `scripts/Reminders.kt`. Windows: `src-tauri/src/remind.rs`, where Windows itself holds the list and `help-planner:` links open the page. Whether a device notifies never syncs.
- Quiet hours (`hush` in `src/remind.ts`, off to begin with) hold back ordinary reminders until they end, or bring them forward to when they begin if that is too late. High importance and reminders set on a card come on time.
- Done and Snooze: a reminder's `ref` names its item and day, and `answer()` in `src/remind.ts` carries it out. Android settles Snooze itself and keeps Done until the planner has saved it (`Reminders.pressed`), and with the app closed it starts `Background` at once. On Windows the buttons are `help-planner:done/…` links. With the app closed they start it without a window (`src/quiet.ts`), and it closes again. The window is therefore hidden in `tauri.conf.json` and shown by `remind::show`.
- `tests/10-notify.spec.ts` covers the list, `tests/notify-on-windows.ps1` and `tests/android.mjs` the real thing. Pushing to the `phone` branch tries both without releasing.

## Discord

- The owner chose this (2 January 2027): reminders reach a Discord channel while every device is off, so the server posts them, and can read their titles and times. Nothing else is ever sent readable. Settings says so before it is turned on. It needs Sync Anywhere.
- After each sync round, `handOver` in `src/relay.ts` gives the server `plan(true)`, the next 30 days, when its fingerprint differs from the one the server has. `plan` therefore has to give the same words in the same order on every device. The server refuses a list from a device that hasn't seen the newest parcel.
- `server/worker.js` keeps the list and the webhook address encrypted with `REMINDERS_KEY`, a secret that `server.yml` makes once. An alarm posts each reminder and drops it. Whether a channel is connected is only known by the server, and devices hear of it with each pull.
- A webhook counts as deleted only when Discord itself says so, with a code. Anything else is tried again until the reminder is too late to be useful.
- `tests/21-discord.spec.ts` runs the real server against a stand-in for Discord.

## Overdue tasks

- `src/settle.ts` opens `src/components/Settle.tsx` the first time the planner is looked at each day, from 4 am, once per device. Settle beside Overdue opens it by hand. Closing it changes nothing.
- `moved` on a task counts new days given after its day had passed (`counted` in `src/data/actions.ts`). From 3, the app asks whether the task still matters.
- Missed days of a repeating task are one line. Moving one leaves a single copy on the new day, so the series keeps its own days (`settleTo`). `tests/14-settle.spec.ts` covers it.

## History of repeating tasks

- The owner wanted a habit tracker for repeating tasks, on each task and as a list on Check-Ins (2 January 2027). It needs no records of its own: `timesOf` in `src/planner/history.ts` reads what came of each copy. `src/components/History.tsx` draws both.
- It says "8 of the last 12" and never counts a streak, so that one missed day resets nothing. A day that was deleted doesn't count. A day that was moved counts by what happened on its new day. Skip in the overdue window only tidies up, so those days stay missed.
- `tests/22-history.spec.ts` covers it.

## Goal signals

- `goalSignal` in `src/planner/signal.ts` decides what an active goal says under its bar: "Behind" when a milestone's day or week has passed and it isn't done, or "Nothing planned" when this week holds no task or event for it. The time left is added to those, and stands alone in the last 30 days. A goal that is fine says nothing. `tests/15-signals.spec.ts` covers it.

## If-then plan

- A goal can hold one: what may get in the way (`hurdle`) and what to do then (`plan`). It stays hidden behind a button beside Why it matters until it is used. `tests/17-plan.spec.ts` covers it.

## GPS and check-ins

- `src/planner/gps.ts` holds the ten steps of a goal's card: what each one asks, when it counts as filled in, and what to say while it's empty. `src/components/Gps.tsx` shows the card on the goal page and the page that goes through it. Most steps are fields the goal had already. The new ones are `keep`, `small`, `works`, `doIt`, `checker` and `checkWhen`.
- A milestone always has the Monday of its `week`, and a `date` once a day was chosen. Read the day with `dayOf`, because an older version moves only the week.
- Answers live in the `answers` table, one record for each question. The id says what it answers (`day/2027-01-06/win`), so two devices never end up with two. Anything asked again gets a new date, except the Life Compass, which is one lasting record with no date.
- `src/planner/checkins.ts` decides which check-in is due (`dueNow`), which week a Weekly Reset closes, and what to offer as the one thing. Before 4 am it is still the day before.
- A move is an ordinary task that the Weekly Reset picked. It is kept under the week it is for. On its day it is the Daily Check-In's first question.
- The pages are in `src/pages/checkins/`. The daily one is a single page, and the others go one question at a time (`src/components/Steps.tsx`). Everything saves while typing, so leaving halfway loses nothing.
- Check-ins are only announced with an active goal, at the times from Settings, also in quiet hours. `tests/20-checkins.spec.ts` covers it.

## Split tasks

- Each part is a task of its own, so the calendar, reminders, goals and overdue need nothing special. `part` holds the id of the first part, on every part including the first.
- Title, goal, importance and energy are copied to every part. Notes, subtasks, links and "done when" are kept once, by the first part. `cardEdits` in `src/data/actions.ts` sends each change to the right place, and `bodyOf` in `src/planner/select.ts` finds the shared ones.
- Deleting the first part hands its notes to the next. A repeating task can't be split. `tests/18-split.spec.ts` covers it.

## Daily limit

- `dayLoad` in `src/planner/select.ts` adds up a day's tasks and timed events, done or not. `src/components/DayLoad.tsx` shows it beside Tasks in the Day view and under the date on the phone's Today, and turns red over the limit from Settings. It starts with no limit and never stops anything. `tests/16-limit.spec.ts` covers it.

## Add from anywhere

- Windows (`src-tauri/src/anywhere.rs`): a shortcut opens a small window over any program, and closing the planner only hides it behind an icon near the clock. Whether it is on, its keys and starting with Windows are kept per device. Started by Windows, the app gets `--tucked` and shows no window.
- The small window runs the same page and shows `src/components/AddBox.tsx`. It never touches the planner: it sends the words to the main window, which saves them and answers (`src/anywhere.ts`).
- Android (`scripts/AddTile.kt`): a button in Quick Settings, sharing text or a link to Help, and holding its icon. All open the Add sheet, and the app before comes back afterwards. Shared words stay a title as they are.
- `tests/19-add-anywhere.spec.ts` covers the screens, `tests/notify-on-windows.ps1` and `tests/android.mjs` the real thing.

## Updates

- Every release needs an entry in `notes.json`: what is new, in words for the people who use it. The Update window shows all versions since theirs.
- `src-tauri/src/update.rs` finds and checks new versions. Windows downloads early. The release also holds the bare program, and the app puts that in its own place while it runs (`swap`), then starts it again at once or when the window closes (`takeOver` in `src/update.ts`). The installer, without a window, is only for when that fails, or when a release leaves out `app_sha256` because it needs more than the one file. `tests/swap-on-windows.ps1` tries it after each release, with a copy that thinks it is version 0.0.1.
- The phone downloads only after Update is pressed, then `scripts/Updater.kt` hands the file to Android, which closes the app and replaces it.

## Sync

- `src-tauri/src/link.rs` is the encrypted link. The phone waits and the PC connects, because Windows blocks incoming connections. `src/link.ts` decides what is sent. `Store.receive` merges: for each field, the later change wins.
- Things the app makes by itself are saved with `byApp`, so they never beat a person's change, and are named the same on every device (`nextId`).
- `tests/8-sync.spec.ts` joins two copies of the screen with the real link. `npm run check` builds the helper it needs.
- Away from home ("Sync Anywhere"): `src-tauri/src/relay.rs` locks each parcel, `server/worker.js` keeps a numbered list of them, and `src/relay.ts` decides what goes. The recovery code is the key. Wi-Fi sync passes it on, so a paired device joins by itself. With `SERVER` empty in `relay.rs`, Settings doesn't mention it.
- After 300 parcels a device replaces them with one that holds everything. An app that knows fewer fields than it has seen never does, because it would lose some.
- With the phone app closed, Android runs `scripts/Background.kt` about every 15 minutes. It opens `src/background.ts` without a screen: one sync round, then a new list of notifications. Its calls go to `src-tauri/src/background.rs`. Once the app starts to open, it can't touch the planner any more.
- `tests/11-anywhere.spec.ts` runs several copies of the screen against a real copy of the server. `.github/workflows/server.yml` puts the server online and tries it there.

## The locked planner file

- `src-tauri/src/db.rs` keeps the planner in SQLCipher, and `vault.rs` keeps its key: Windows locks the key to the Windows account, Android (`scripts/Vault.kt`) to its key store. On Linux, for the checks, the key lies open beside the planner.
- A readable planner from before 0.5.0 is copied into a locked one, compared row by row, and then replaced in one step. If that fails, the old one stays in use.
- Backups beside the planner are locked too. Copies saved elsewhere are readable, because they are for the day the device is gone.
- Without its key, the app shows `src/Locked.tsx`. Starting again moves everything to a `locked-planner-1` folder and deletes nothing. `cargo test --lib` and `tests/13-locked.spec.ts` cover it.

## Backup

- `src/backup.ts` makes one a day, decides which old ones go, and restores. `src-tauri/src/backup.rs` keeps the files, and `scripts/MainActivity.kt` saves a copy elsewhere on the phone.
- Restoring is made of ordinary edits through `store.save`, so it can be undone and it syncs. `tests/12-backup.spec.ts` covers it.

## Stack

Tauri 2, React, TypeScript and SQLite, for Windows and Android. The Android project is made fresh in GitHub Actions by `scripts/android.mjs`, not stored here.

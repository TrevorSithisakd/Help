# Help

A planner that keeps your goals in view. It runs on your own computer and needs no account or internet connection.

**Status:** the first build works and passes its 46 automated checks. The owner's checks on Windows are next. It covers the calendar, tasks, goals and card pages, with no AI.

- [What the first build must do](docs/checks.md)
- [Design](docs/design/README.md)

## Release a version

Run `scripts/set-version.sh 0.1.4` with the next number and push. The Windows workflow builds it, publishes a release, then updates the previous release to it on a real Windows machine. If that update fails, the release is withdrawn.

## Run it

- **Windows app:** download the setup file from the [latest release](https://github.com/TrevorSithisakd/Help/releases/latest). After that the app finds new versions itself and shows an Update button.
- **In a browser, for development:** `npm ci`, then `npm run dev`.
- **Checks:** `npm run check` runs all 46. `npm run check -- C3 D` runs one check and one group.

Your planner is saved in `%APPDATA%\planner.help.desktop\planner.db`. Copy that file while the app is closed to back it up.

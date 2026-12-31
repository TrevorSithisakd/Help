# Help

A planner that keeps your goals in view. It runs on your own computer and needs no account or internet connection.

**Status:** the first build works and passes its 46 automated checks. The owner's checks on Windows are next. It covers the calendar, tasks, goals and card pages, with no AI.

- [What the first build must do](docs/checks.md)
- [Design](docs/design/README.md)

## Run it

- **Windows app:** every push builds an installer. Open the latest [Windows app run](https://github.com/TrevorSithisakd/Help/actions/workflows/windows.yml) and download `Help-windows-installer`.
- **In a browser, for development:** `npm ci`, then `npm run dev`.
- **Checks:** `npm run check` runs all 46. `npm run check -- C3 D` runs one check and one group.

Your planner is saved in `%APPDATA%\planner.help.desktop\planner.db`. Copy that file while the app is closed to back it up.

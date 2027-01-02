# Help

A planner that keeps your goals in view. It runs on your own computer and needs no account or internet connection.

**Status:** the first build works and passes its 46 automated checks. The owner's checks on Windows are next. It covers the calendar, tasks, goals and card pages, with no AI.

- [What the first build must do](docs/checks.md)
- [Design](docs/design/README.md)

The goal cards and check-ins are based on Ali Abdaal's GPS method and Life Compass. The Odyssey Plan comes from "Designing Your Life" by Bill Burnett and Dave Evans.

## Release a version

Run `scripts/set-version.sh 0.1.4` with the next number, say what is new in `notes.json`, and push. GitHub builds the Windows and Android apps, pairs and syncs the Android one on an emulator, publishes a release, then updates the previous release to it on a real Windows machine, and lets a copy replace itself without the installer. If either fails, the release is withdrawn.

The Android app is signed with the repository secrets `ANDROID_KEY` (a keystore in base64) and `ANDROID_KEY_PASSWORD`. Without them it gets a throwaway key: it installs, but it can't replace an older copy, and phones aren't told about it.

## Run it

- **Windows app:** download the setup file from the [latest release](https://github.com/TrevorSithisakd/Help/releases/latest). After that the app finds new versions itself and shows an Update button.
- **Android app:** open the same page on the phone and download the file ending in `android.apk`. To sync, open Settings on both, then Sync, and type the phone's code on the PC.
- **In a browser, for development:** `npm ci`, then `npm run dev`.
- **Checks:** `npm run check` runs all 46. `npm run check -- C3 D` runs one check and one group.

Your planner is saved in `%APPDATA%\planner.help.desktop\planner.db`. Copy that file while the app is closed to back it up.

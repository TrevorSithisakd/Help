/** Makes the Android project in src-tauri/gen/android, then adds what the app needs. Needs the Android SDK and NDK. */
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const run = (c) => execSync(c, { stdio: "inherit" });
run("npx tauri android init --ci");
run("npx tauri icon src-tauri/icons/128x128@2x.png");
run("git checkout -- src-tauri/icons");

const main = "src-tauri/gen/android/app/src/main";
const edit = (file, from, to) => {
  const s = readFileSync(file, "utf8");
  if (!s.includes(from)) throw new Error(`${file} has changed: "${from}" isn't there`);
  writeFileSync(file, s.replace(from, to));
};
// The planner stays on the phone: Android must not copy it to a Google account.
edit(`${main}/AndroidManifest.xml`, "<application", '<application\n        android:allowBackup="false"\n        android:fullBackupContent="false"');
edit(`${main}/AndroidManifest.xml`, "<application", '<uses-permission android:name="android.permission.CHANGE_WIFI_MULTICAST_STATE" />\n    <application');
const uses = (name, more = "") => `<uses-permission android:name="android.permission.${name}"${more} />\n    `;
edit(`${main}/AndroidManifest.xml`, "<application", `${uses("POST_NOTIFICATIONS")}${uses("USE_EXACT_ALARM")}${uses("SCHEDULE_EXACT_ALARM", ' android:maxSdkVersion="32"')}${uses("RECEIVE_BOOT_COMPLETED")}${uses("REQUEST_INSTALL_PACKAGES")}${uses("UPDATE_PACKAGES_WITHOUT_USER_ACTION")}<application`);
edit(`${main}/AndroidManifest.xml`, "</application>", `    <receiver android:name=".ReminderAlarm" android:exported="false">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
                <action android:name="android.intent.action.TIMEZONE_CHANGED" />
                <action android:name="android.intent.action.TIME_SET" />
            </intent-filter>
        </receiver>
        <receiver android:name=".InstallAnswer" android:exported="false" />
    </application>`);
mkdirSync(`${main}/res/drawable`, { recursive: true });
writeFileSync(`${main}/res/drawable/ic_reminder.xml`, readFileSync("scripts/ic_reminder.xml", "utf8"));
writeFileSync(`${main}/java/planner/help/phone/Reminders.kt`, readFileSync("scripts/Reminders.kt", "utf8"));
writeFileSync(`${main}/java/planner/help/phone/Updater.kt`, readFileSync("scripts/Updater.kt", "utf8"));
writeFileSync(`${main}/java/planner/help/phone/MainActivity.kt`, readFileSync("scripts/MainActivity.kt", "utf8"));

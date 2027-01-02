/** Makes the Android project in src-tauri/gen/android, then adds what the app needs. Needs the Android SDK and NDK. */
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const run = (c) => execSync(c, { stdio: "inherit" });
run("npx tauri android init --ci");
run("npx tauri icon src-tauri/icons/source/icon.json");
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
edit(`${main}/AndroidManifest.xml`, "<application", `${uses("POST_NOTIFICATIONS")}${uses("USE_EXACT_ALARM")}${uses("SCHEDULE_EXACT_ALARM", ' android:maxSdkVersion="32"')}${uses("RECEIVE_BOOT_COMPLETED")}${uses("ACCESS_NETWORK_STATE")}${uses("REQUEST_INSTALL_PACKAGES")}${uses("UPDATE_PACKAGES_WITHOUT_USER_ACTION")}<application`);
edit(`${main}/AndroidManifest.xml`, "</application>", `    <receiver android:name=".ReminderAlarm" android:exported="false">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
                <action android:name="android.intent.action.TIMEZONE_CHANGED" />
                <action android:name="android.intent.action.TIME_SET" />
            </intent-filter>
        </receiver>
        <service android:name=".Background" android:permission="android.permission.BIND_JOB_SERVICE" android:exported="false" />
        <receiver android:name=".ReminderButton" android:exported="false" />
        <receiver android:name=".InstallAnswer" android:exported="false" />
        <service android:name=".AddTile" android:label="Add a Task" android:icon="@drawable/ic_add" android:permission="android.permission.BIND_QUICK_SETTINGS_TILE" android:exported="true">
            <intent-filter>
                <action android:name="android.service.quicksettings.action.QS_TILE" />
            </intent-filter>
        </service>
    </application>`);
// Text and links can be shared to Help. This goes into the app's only screen, before its own filter.
edit(`${main}/AndroidManifest.xml`, "<intent-filter>", `<intent-filter android:label="Add a Task">
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="text/plain" />
            </intent-filter>
            <intent-filter>`);
mkdirSync(`${main}/res/drawable`, { recursive: true });
writeFileSync(`${main}/res/drawable/ic_add.xml`, readFileSync("scripts/ic_add.xml", "utf8"));
writeFileSync(`${main}/java/planner/help/phone/AddTile.kt`, readFileSync("scripts/AddTile.kt", "utf8"));
writeFileSync(`${main}/res/drawable/ic_reminder.xml`, readFileSync("scripts/ic_reminder.xml", "utf8"));
writeFileSync(`${main}/java/planner/help/phone/Reminders.kt`, readFileSync("scripts/Reminders.kt", "utf8"));
writeFileSync(`${main}/java/planner/help/phone/Background.kt`, readFileSync("scripts/Background.kt", "utf8"));
run("npx vite build -c vite.background.ts --logLevel warn");
mkdirSync(`${main}/assets`, { recursive: true });
writeFileSync(`${main}/assets/background.html`, `<!doctype html><meta charset="utf-8"><body><script>${readFileSync("dist-background/background.js", "utf8").replaceAll("</script", "<\\/script")}</script>`);
writeFileSync(`${main}/java/planner/help/phone/Vault.kt`, readFileSync("scripts/Vault.kt", "utf8"));
writeFileSync(`${main}/java/planner/help/phone/Updater.kt`, readFileSync("scripts/Updater.kt", "utf8"));
writeFileSync(`${main}/java/planner/help/phone/MainActivity.kt`, readFileSync("scripts/MainActivity.kt", "utf8"));

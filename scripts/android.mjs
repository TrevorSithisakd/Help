/** Makes the Android project in src-tauri/gen/android, then adds what the app needs. Needs the Android SDK and NDK. */
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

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
writeFileSync(`${main}/java/planner/help/phone/MainActivity.kt`, readFileSync("scripts/MainActivity.kt", "utf8"));

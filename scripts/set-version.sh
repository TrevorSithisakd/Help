#!/bin/sh
# Sets the app's version everywhere it is written: scripts/set-version.sh 0.1.4
set -e
cd "$(dirname "$0")/.."
npm version "$1" --no-git-tag-version --allow-same-version >/dev/null
sed -i -E "s/^(  \"version\": )\"[^\"]+\"/\1\"$1\"/" src-tauri/tauri.conf.json
sed -i -E "0,/^version = /s/^version = .*/version = \"$1\"/" src-tauri/Cargo.toml
sed -i -E "/^name = \"help\"$/{n;s/.*/version = \"$1\"/}" src-tauri/Cargo.lock

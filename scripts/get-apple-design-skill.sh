#!/usr/bin/env bash
# Fetches the Apple design skill (MIT, github.com/dickwu/apple-design-skill) at the version this design used.
set -euo pipefail
dir="$(cd "$(dirname "$0")/.." && pwd)/.claude/skills/apple-design"
[ -d "$dir/.git" ] || git clone https://github.com/dickwu/apple-design-skill.git "$dir"
git -C "$dir" checkout --quiet 1a49b2289d23e34be196334786c8d176827586a5
echo "Apple design skill ready in $dir"

#!/usr/bin/env bash
# One-shot iOS release for the battery and Live Activity changes.
set -euo pipefail
cd "$(dirname "$0")/.."

fail() { printf 'Error: %s\n' "$*" >&2; exit 1; }

for tool in git node pnpm eas; do
  command -v "$tool" >/dev/null || fail "Missing $tool"
done

[[ $(git branch --show-current) == master ]] || fail "Switch to master first."
[[ -z $(git status --porcelain -- :/ ':(exclude,top)apps/mobile/**') ]] ||
  fail "Review changes outside apps/mobile before releasing."

git fetch origin master
git merge-base --is-ancestor origin/master HEAD || fail "Update master first."
eas whoami

# EAS manages the iOS build number remotely. Keep the existing JSON formatting.
node <<'NODE'
const fs = require('node:fs')
const files = ['app.json', 'package.json']
const updates = files.map(file => {
  const text = fs.readFileSync(file, 'utf8')
  const version = source => {
    const json = JSON.parse(source)
    return file === 'app.json' ? json.expo.version : json.version
  }
  if (version(text) !== '1.3.26') throw Error('Expected 1.3.26 in ' + file + '. Check the release state before retrying.')
  const updated = text.replace('"version": "1.3.26"', '"version": "1.3.27"')
  if (version(updated) !== '1.3.27') throw Error('Could not update ' + file)
  return updated
})
files.forEach((file, i) => fs.writeFileSync(file, updates[i]))
NODE

pnpm run runtime:record
git add -A -- .
git diff --cached --check
git diff --cached --stat
git commit -m "Release 1.3.27 - Battery optimizations, efficient widgets and Live Activities"
git push origin HEAD:master

# Runs verification, then builds iOS and auto-submits that build to TestFlight.
pnpm run release:ios

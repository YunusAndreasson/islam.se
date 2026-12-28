#!/usr/bin/env node
// `pnpm ship` puts HEAD live, but the hetzner box rebuilds origin/master every night at
// 01:30 and deploys that. A ship from any commit master lacks is therefore undone by
// morning: on 2026-12-12 work moved to a `main` branch, was shipped from there at 23:03,
// and the nightly put master's 14-hour-old tree back at 01:33. Refuse such a ship up front.
//   SHIP_OFF_MASTER=1 pnpm ship   # same-day preview you accept losing overnight
import { execFileSync } from "node:child_process";

const git = (...args) =>
	execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

if (process.env.SHIP_OFF_MASTER === "1") {
	console.warn("⚠ SHIP_OFF_MASTER=1: shipping a commit the nightly deploy will overwrite at 01:30");
	process.exit(0);
}

try {
	git("fetch", "--quiet", "origin", "master");
} catch {
	console.warn("⚠ could not fetch origin/master — checking against the last fetched copy");
}

const head = git("rev-parse", "--short", "HEAD");
const branch = git("rev-parse", "--abbrev-ref", "HEAD");
try {
	git("merge-base", "--is-ancestor", "HEAD", "origin/master");
} catch {
	console.error(`✗ refusing to ship ${head} (${branch}): origin/master does not contain it.`);
	console.error(
		"  The 01:30 nightly on hetzner deploys origin/master and would put older code back.",
	);
	console.error(
		"  Push it to master first (git push origin HEAD:master), or SHIP_OFF_MASTER=1 to accept that.",
	);
	process.exit(1);
}

const dirty = git("status", "--porcelain", "--untracked-files=no");
if (dirty) {
	console.warn(
		"⚠ uncommitted changes are being shipped; the nightly deploy will drop them unless they reach master.",
	);
}
console.log(`✓ ${head} is on origin/master`);

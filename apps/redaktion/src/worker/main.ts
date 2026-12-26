import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { migrateDb, openDb } from "../db/client.ts";
import { isAway, limitResetsAt, nightBuildNear, tryAgainAt } from "../desk/limits.ts";
import { claim, fail, finish, type Job, note, park, recover, timesSaid } from "../desk/queue.ts";
import { UsageLimit } from "./models.ts";
import { publicRepo } from "./paths.ts";
import { prepareAhead, STEPS } from "./steps.ts";

/**
 * The desk's worker. It takes jobs from the database, one from each lane at a time, and
 * keeps going when the web server restarts. Everything it does can be resumed: a job that
 * is cut off goes back in the queue, and the pipeline continues from its checkpoints.
 */

const db = openDb();
migrateDb(db);
const log = (text: string) => console.log(`${new Date().toISOString()} ${text}`);

const AWAY_STAGE = "The network was away";

let stopping = false;
for (const signal of ["SIGTERM", "SIGINT"] as const)
	process.on(signal, () => {
		if (stopping) process.exit(0);
		stopping = true;
		log(`${signal}: no new jobs; the running ones resume after the restart`);
		// systemd kills the model processes with us, and `recover` requeues their jobs.
		process.exit(0);
	});

/** The site's build needs most of the machine for some minutes. No job starts beside it. */
function building(): boolean {
	const unit = process.env.REDAKTION_BUILD_UNIT;
	if (!unit) return false;
	const run = spawnSync("systemctl", ["is-active", unit], { encoding: "utf8" });
	return /^(activating|active)$/.test((run.stdout ?? "").trim());
}

let pulledAt = 0;
/** Read the site as it stands: ideas and links must know the newest essays. */
function refresh(): void {
	if (process.env.REDAKTION_PULL !== "1" || Date.now() - pulledAt < 10 * 60_000) return;
	const repo = publicRepo();
	if (!existsSync(join(repo, ".git"))) return;
	const run = spawnSync("git", ["-C", repo, "pull", "--ff-only", "--quiet"], {
		encoding: "utf8",
		timeout: 120_000,
	});
	if (run.status === 0) pulledAt = Date.now();
	else log(`git pull failed: ${run.stderr.trim().slice(0, 300)}`);
}

async function work(job: Job): Promise<void> {
	const began = Date.now();
	log(`job ${job.id} ${job.kind}${job.essayId ? ` essay ${job.essayId}` : ""} starts`);
	try {
		await STEPS[job.kind](db, job);
		finish(db, job.id);
		log(`job ${job.id} done in ${Math.round((Date.now() - began) / 1000)} s`);
	} catch (error) {
		const text = error instanceof Error ? error.message : String(error);
		if (error instanceof UsageLimit) {
			const until = limitResetsAt(text);
			park(db, job.id, until, text);
			note(db, job.id, "Waiting for the usage limit", `Until ${new Date(until).toISOString()}`);
			log(`job ${job.id} waits until ${new Date(until).toISOString()}`);
			return;
		}
		const again = isAway(text) ? tryAgainAt(timesSaid(db, job.id, AWAY_STAGE)) : null;
		if (again) {
			park(db, job.id, again, text);
			note(db, job.id, AWAY_STAGE, `Tries again at ${new Date(again).toISOString()}`);
			log(`job ${job.id} tries again at ${new Date(again).toISOString()}: ${text.slice(0, 200)}`);
		} else {
			fail(db, job.id, text);
			note(db, job.id, "Stopped", text);
			log(`job ${job.id} failed: ${text.slice(0, 500)}`);
		}
	}
}

async function lane(name: "long" | "short"): Promise<void> {
	// biome-ignore lint/nursery/noUnmodifiedLoopCondition: the signal handler sets it.
	while (!stopping) {
		const night = Boolean(process.env.REDAKTION_BUILD_UNIT) && nightBuildNear(Date.now());
		const wait = building() || (name === "long" && night);
		const job = wait ? undefined : claim(db, Date.now(), name);
		if (!job) {
			await sleep(3000);
			continue;
		}
		refresh();
		await work(job);
	}
}

async function ahead(): Promise<void> {
	// biome-ignore lint/nursery/noUnmodifiedLoopCondition: the signal handler sets it.
	while (!stopping) {
		try {
			if (process.env.REDAKTION_AHEAD === "1") prepareAhead(db);
		} catch (error) {
			log(`preparing ahead failed: ${error}`);
		}
		await sleep(15 * 60_000);
	}
}

log(`worker up, ${recover(db)} job(s) resumed`);
await Promise.all([lane("long"), lane("short"), ahead()]);

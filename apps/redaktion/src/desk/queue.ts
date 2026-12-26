import { and, asc, eq, inArray, isNull, lte, notInArray, or } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { type JobKind, jobEvents, jobs } from "../db/schema.ts";

export type Job = typeof jobs.$inferSelect;
export const stamp = (at = Date.now()) => new Date(at).toISOString();

/** What the owner is waiting for goes first; what is prepared ahead takes what is left. */
export const PRIORITY = { waited: 1, normal: 5, ahead: 9 } as const;

/** Add a job, unless the same work for the same essay is already waiting or running. */
export function enqueue(
	db: Db,
	kind: JobKind,
	options: {
		essayId?: number;
		payload?: Record<string, unknown>;
		priority?: number;
		notBefore?: string;
	} = {},
): Job {
	const essay =
		options.essayId === undefined ? isNull(jobs.essayId) : eq(jobs.essayId, options.essayId);
	const payload = options.payload ?? {};
	const same = db
		.select()
		.from(jobs)
		.where(and(eq(jobs.kind, kind), essay, inArray(jobs.status, ["queued", "waiting"])))
		.all()
		.find((job) => JSON.stringify(job.payload) === JSON.stringify(payload));
	if (same) return same;
	return db
		.insert(jobs)
		.values({
			kind,
			essayId: options.essayId,
			payload,
			priority: options.priority ?? PRIORITY.normal,
			notBefore: options.notBefore,
		})
		.returning()
		.get();
}

/** A run of these takes one to three hours. They get a lane of their own, so that a comment
 *  is answered while an essay is being written. */
const LONG: JobKind[] = ["evidence", "write", "ideas"];

/** Take the next job that may run now, from one lane or from both. */
export function claim(db: Db, now = Date.now(), lane?: "long" | "short"): Job | undefined {
	return db.transaction((tx) => {
		const next = tx
			.select()
			.from(jobs)
			.where(
				and(
					inArray(jobs.status, ["queued", "waiting"]),
					lane === "long" ? inArray(jobs.kind, LONG) : undefined,
					lane === "short" ? notInArray(jobs.kind, LONG) : undefined,
					or(isNull(jobs.notBefore), lte(jobs.notBefore, stamp(now))),
				),
			)
			.orderBy(asc(jobs.priority), asc(jobs.id))
			.limit(1)
			.get();
		if (!next) return undefined;
		return tx
			.update(jobs)
			.set({
				status: "running",
				startedAt: stamp(now),
				notBefore: null,
				attempts: next.attempts + 1,
				error: "",
			})
			.where(eq(jobs.id, next.id))
			.returning()
			.get();
	});
}

export function finish(db: Db, id: number): void {
	db.update(jobs)
		.set({ status: "done", stage: "", finishedAt: stamp() })
		.where(eq(jobs.id, id))
		.run();
}

export function fail(db: Db, id: number, error: string): void {
	db.update(jobs)
		.set({ status: "failed", error: error.slice(0, 2000), finishedAt: stamp() })
		.where(eq(jobs.id, id))
		.run();
}

/** Set a job aside until a usage limit resets. It keeps its place and its checkpoints. */
export function park(db: Db, id: number, until: number, why: string): void {
	db.update(jobs)
		.set({ status: "waiting", notBefore: stamp(until), error: why.slice(0, 500) })
		.where(eq(jobs.id, id))
		.run();
}

export function note(db: Db, jobId: number, stage: string, text: string): void {
	db.insert(jobEvents)
		.values({ jobId, stage, text: text.slice(0, 500) })
		.run();
	db.update(jobs).set({ stage }).where(eq(jobs.id, jobId)).run();
}

/** How often a job has reported this stage. */
export const timesSaid = (db: Db, jobId: number, stage: string): number =>
	db
		.select({ id: jobEvents.id })
		.from(jobEvents)
		.where(and(eq(jobEvents.jobId, jobId), eq(jobEvents.stage, stage)))
		.all().length;

/** After a restart nothing is running, whatever the table says. The work resumes. */
export function recover(db: Db): number {
	return db
		.update(jobs)
		.set({
			status: "queued",
			error: "The worker restarted; the job resumes from its last checkpoint.",
		})
		.where(eq(jobs.status, "running"))
		.run().changes;
}

export function cancel(db: Db, id: number): void {
	db.update(jobs)
		.set({ status: "cancelled", finishedAt: stamp() })
		.where(and(eq(jobs.id, id), inArray(jobs.status, ["queued", "waiting", "failed"])))
		.run();
}

export function retry(db: Db, id: number): void {
	db.update(jobs)
		.set({ status: "queued", notBefore: null, finishedAt: null, error: "" })
		.where(and(eq(jobs.id, id), inArray(jobs.status, ["failed", "waiting"])))
		.run();
}

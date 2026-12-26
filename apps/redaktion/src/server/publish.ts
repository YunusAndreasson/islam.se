import { execFileSync } from "node:child_process";
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	renameSync,
	writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { and, desc, eq, inArray } from "drizzle-orm";
import { type Db, dataDir } from "../db/client.ts";
import { checks, covers, essays, publications } from "../db/schema.ts";
import { digest, essayById, latest, Refused } from "../desk/actions.ts";
import { buildArticle, rawHtml, sent, slugify } from "../desk/article.ts";
import { stamp } from "../desk/queue.ts";

/**
 * The web server's half of publishing. It writes a request that only this user can write,
 * and a root script (scripts/redaktion/publish.py) does the rest and answers in the same
 * folder.
 */

const outbox = () => resolve(process.env.REDAKTION_OUTBOX ?? join(dataDir(), "outbox"));
const repo = () => process.env.REDAKTION_REPO;

export function requestPublish(
	db: Db,
	essayId: number,
	input: { versionId: number; mark: string; slug: string },
): void {
	const essay = essayById(db, essayId);
	const version = latest(db, essayId);
	const update = essay.publishedAt !== null;
	if (!version || version.id !== input.versionId || digest(version) !== input.mark)
		throw new Refused(
			"The text is not the one you have on screen. Reload the page and look at it again.",
		);
	if (!(update || essay.state === "ready"))
		throw new Refused("The essay is not ready to publish yet.");
	if (!essay.category) throw new Refused("Choose a subject first.");
	const cover = essay.coverId
		? db.select().from(covers).where(eq(covers.id, essay.coverId)).get()
		: undefined;
	if (!cover?.file) throw new Refused("Choose a cover first.");
	const results = db.select().from(checks).where(eq(checks.versionId, version.id)).all();
	if (results.length === 0) throw new Refused("The checks have not run on this text yet.");
	const stopped = results.filter((c) => c.blocking && !c.ok);
	if (stopped.length)
		throw new Refused(`These checks must pass first: ${stopped.map((c) => c.name).join(", ")}.`);
	if (rawHtml(version.body).length) throw new Refused("The text contains HTML.");
	const slug = update ? (essay.slug ?? "") : slugify(input.slug);
	if (!slug) throw new Refused("The essay needs an address.");
	const busy = db
		.select()
		.from(publications)
		.where(and(eq(publications.essayId, essayId), eq(publications.status, "requested")))
		.get();
	if (busy) throw new Refused("The essay is being published already.");

	const publishedAt = essay.publishedAt ?? stamp();
	const essayFile = buildArticle({
		title: version.title,
		description: version.description,
		body: version.body,
		category: essay.category,
		publishedAt,
		updatedAt: update ? stamp() : undefined,
		imageAlt: cover.alt,
		imageCaption: cover.caption,
	});
	const row = db
		.insert(publications)
		.values({ essayId, versionId: version.id, request: sent({ ...essay, slug }) })
		.returning()
		.get();
	const folder = join(outbox(), String(row.id));
	const draft = join(outbox(), `.${row.id}`);
	try {
		mkdirSync(draft, { recursive: true, mode: 0o700 });
		writeFileSync(join(draft, "essay.md"), essayFile);
		copyFileSync(join(dataDir(), "covers", String(essayId), cover.file), join(draft, "cover.webp"));
		writeFileSync(join(draft, "request.json"), JSON.stringify({ slug, update }));
		// The script looks for finished folders, so this one appears all at once.
		renameSync(draft, folder);
	} catch (error) {
		db.update(publications)
			.set({
				status: "failed",
				message: `The request could not be written: ${error}`,
				updatedAt: stamp(),
			})
			.where(eq(publications.id, row.id))
			.run();
		throw error;
	}
	setState(db, essayId, { state: "publishing", slug });
}

function setState(db: Db, id: number, values: Partial<typeof essays.$inferInsert>): void {
	db.update(essays)
		.set({ ...values, updatedAt: stamp() })
		.where(eq(essays.id, id))
		.run();
}

/** Read the script's answers. Called before pages are built and on every status tick. */
export function readAnswers(db: Db): void {
	const waiting = db
		.select()
		.from(publications)
		.where(inArray(publications.status, ["requested", "pushed"]))
		.orderBy(desc(publications.id))
		.limit(20)
		.all();
	for (const p of waiting) {
		const path = join(outbox(), String(p.id), "result.json");
		if (!existsSync(path)) continue;
		let result: { status: typeof p.status; message: string; commit: string };
		try {
			result = JSON.parse(readFileSync(path, "utf8"));
		} catch {
			continue;
		}
		if (result.status === p.status && result.message === p.message) continue;
		db.transaction(() => {
			db.update(publications)
				.set({ status: result.status, message: result.message, updatedAt: stamp() })
				.where(eq(publications.id, p.id))
				.run();
			const essay = essayById(db, p.essayId);
			if (result.status === "failed")
				setState(db, essay.id, { state: essay.publishedAt ? "published" : "ready" });
			else if (result.commit)
				setState(db, essay.id, {
					state: "published",
					publishedAt: essay.publishedAt ?? p.createdAt,
					publishedCommit: result.commit,
					lookBackAt: essay.publishedAt
						? essay.lookBackAt
						: stamp(Date.parse(p.createdAt) + 30 * 86_400_000),
				});
		});
	}
}

export interface Pending {
	/** Commits on master that the server has not built yet. They go live with the essay. */
	commits: string[];
	/** Something in them that makes the build refuse. */
	blocked: string;
}

export function pendingOnMaster(): Pending | null {
	const dir = repo();
	const mark = process.env.REDAKTION_DEPLOYED;
	if (!(dir && mark && existsSync(mark))) return null;
	const git = (...args: string[]) =>
		// The clone belongs to the worker's user, and git asks to be told that this is fine.
		execFileSync("git", ["-C", dir, ...args], {
			encoding: "utf8",
			timeout: 10_000,
			env: {
				PATH: "/usr/bin:/bin",
				LANG: "C.UTF-8",
				GIT_CONFIG_COUNT: "1",
				GIT_CONFIG_KEY_0: "safe.directory",
				GIT_CONFIG_VALUE_0: dir,
			},
		});
	try {
		const sha = readFileSync(mark, "utf8").trim();
		if (!/^[0-9a-f]{40}$/.test(sha)) return null;
		const log = git("log", "--format=%s", "-n", "60", `${sha}..HEAD`).split("\n").filter(Boolean);
		const words = git("log", "--format=%B", `${sha}..HEAD`);
		const blocked = existsSync(join(dir, ".no-ship"))
			? "master holds a .no-ship file, so the build will refuse."
			: /EJ GRANSKAD|FÅR INTE SHIPPAS|DO NOT SHIP/i.test(words)
				? "A commit on master is marked as not to be published, so the build will refuse."
				: "";
		return { commits: log, blocked };
	} catch {
		return null;
	}
}

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Db, migrateDb, openDb } from "../db/client.ts";
import { checks, covers, essays, publications, versions } from "../db/schema.ts";
import { digest, Refused } from "../desk/actions.ts";
import { readAnswers, requestPublish } from "./publish.ts";

let db: Db;
let dir: string;
const outbox = () => join(dir, "outbox");
const requests = () => readdirSync(outbox());
const essay = (id: number) => db.select().from(essays).where(eq(essays.id, id)).get();
const answer = (id: number, result: { status: string; message: string; commit: string }) =>
	writeFileSync(join(outbox(), String(id), "result.json"), JSON.stringify(result));

/** An essay the owner has read to the end: a text, a picked cover and one check that passed. */
function ready(published?: { at: string; slug: string }) {
	const { id } = db
		.insert(essays)
		.values({
			workingTitle: "t",
			type: "arkivfynd",
			state: published ? "published" : "ready",
			category: "Etik",
			publishedAt: published?.at,
			slug: published?.slug,
		})
		.returning()
		.get();
	const version = db
		.insert(versions)
		.values({
			essayId: id,
			n: 1,
			title: "En lånad gryta",
			description: "Om lån.",
			body: "Texten.",
			origin: "pipeline",
		})
		.returning()
		.get();
	const cover = db
		.insert(covers)
		.values({ essayId: id, idea: "i", brief: "b", alt: "En gryta", caption: "c", file: "1.webp" })
		.returning()
		.get();
	db.update(essays).set({ coverId: cover.id }).where(eq(essays.id, id)).run();
	mkdirSync(join(dir, "covers", String(id)), { recursive: true });
	writeFileSync(join(dir, "covers", String(id), "1.webp"), "picture");
	const check = (ok: boolean) =>
		db
			.insert(checks)
			.values({ essayId: id, versionId: version.id, name: "Quran", ok, blocking: true, detail: "" })
			.run();
	check(true);
	return {
		id,
		check,
		input: { versionId: version.id, mark: digest(version), slug: "En lånad gryta" },
	};
}

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "redaktion-publish-"));
	mkdirSync(outbox());
	vi.stubEnv("REDAKTION_DATA", dir);
	vi.stubEnv("REDAKTION_OUTBOX", outbox());
	db = openDb(":memory:");
	migrateDb(db);
});
afterEach(() => {
	vi.unstubAllEnvs();
	rmSync(dir, { recursive: true, force: true });
});

describe("publishing an essay", () => {
	it("asks for nothing while the owner still reads, when the text has changed or a check has failed", () => {
		const { id, input, check } = ready();
		const inState = (state: "reading" | "ready") =>
			db.update(essays).set({ state }).where(eq(essays.id, id)).run();
		inState("reading");
		expect(() => requestPublish(db, id, input)).toThrow(/not ready/);
		inState("ready");
		expect(() => requestPublish(db, id, { ...input, mark: "another text" })).toThrow(Refused);
		check(false);
		expect(() => requestPublish(db, id, input)).toThrow(/checks must pass first: Quran/);
		expect(requests()).toEqual([]);
		expect(essay(id)?.state).toBe("ready");
	});

	it("hands over the text on screen with its cover, once", () => {
		const { id, input } = ready();
		requestPublish(db, id, input);
		expect(requests(), "one finished folder, and no draft left beside it").toEqual(["1"]);
		const file = (name: string) => readFileSync(join(outbox(), "1", name), "utf8");
		expect(file("essay.md")).toContain('title: "En lånad gryta"');
		expect(file("essay.md")).not.toContain("updatedAt");
		expect(file("cover.webp")).toBe("picture");
		expect(JSON.parse(file("request.json"))).toEqual({ slug: "en-lanad-gryta", update: false });
		expect(essay(id)?.state).toBe("publishing");
		expect(() => requestPublish(db, id, input)).toThrow(Refused);
		expect(requests()).toHaveLength(1);
	});

	it("keeps the first date and the address of a published essay, whatever the answer is", () => {
		const first = { at: "2026-10-01T08:00:00.000Z", slug: "grytan" };
		const { id, input } = ready(first);
		requestPublish(db, id, { ...input, slug: "nytt-namn" });
		expect(() => requestPublish(db, id, input), "a second press").toThrow(/published already/);
		expect(readFileSync(join(outbox(), "1", "essay.md"), "utf8")).toContain(first.at);
		answer(1, { status: "failed", message: "The build refused.", commit: "" });
		readAnswers(db);
		expect(essay(id), "a failed update leaves the essay published").toMatchObject({
			state: "published",
			publishedAt: first.at,
			publishedCommit: null,
		});

		requestPublish(db, id, input);
		answer(2, { status: "live", message: "", commit: "abc123" });
		readAnswers(db);
		expect(essay(id)).toMatchObject({
			state: "published",
			slug: first.slug,
			publishedAt: first.at,
			publishedCommit: "abc123",
		});
		expect(
			db
				.select()
				.from(publications)
				.all()
				.map((p) => p.status),
		).toEqual(["failed", "live"]);
	});
});

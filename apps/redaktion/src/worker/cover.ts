import { spawn, spawnSync } from "node:child_process";
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	renameSync,
	rmSync,
	statSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { covers } from "../db/schema.ts";
import { CoverCheck } from "../desk/contracts.ts";
import { editBrief } from "../desk/picture.ts";
import { askClaude, raise } from "./models.ts";
import { coversDir, publicRepo } from "./paths.ts";

/**
 * The pictures the owner approved as the register to match. They are the same four as in
 * .claude/skills/feature-image/scripts/bild.sh; more than four pulls the model to copying.
 */
const REFERENCES = [
	"fordjupning/hijab.webp",
	"fordjupning/aktenskap.webp",
	"samma-stjarnhimmel.webp",
	"fordjupning/doden.webp",
];
const TIMEOUT_MS = 15 * 60_000;

const images = () => join(publicRepo(), "apps/web/src/assets/images");

function magick(args: string[]): void {
	// ImageMagick 7 has `magick`; Ubuntu 24.04 ships 6, where the same command is `convert`.
	for (const command of ["magick", "convert"]) {
		const run = spawnSync(command, args, { encoding: "utf8", timeout: 60_000 });
		if (run.error) continue;
		if (run.status !== 0) throw new Error(`${command}: ${run.stderr.slice(0, 400)}`);
		return;
	}
	throw new Error("ImageMagick is not installed.");
}

/** One Codex call that ends in a picture. Codex leaves it in its own folder, by session. */
async function draw(brief: string, attached: string[], out: string): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "redaktion-bild-"));
	try {
		const log = await new Promise<{ code: number | null; text: string }>((resolve, reject) => {
			const child = spawn(
				"codex",
				[
					"exec",
					"--skip-git-repo-check",
					"-s",
					"read-only",
					"-C",
					dir,
					...attached.flatMap((file) => ["-i", file]),
					"-",
				],
				{ stdio: ["pipe", "pipe", "pipe"] },
			);
			let text = "";
			const keep = (chunk: Buffer) => {
				if (text.length < 400_000) text += chunk.toString();
			};
			const timer = setTimeout(() => child.kill("SIGKILL"), TIMEOUT_MS);
			child.stdout.on("data", keep);
			child.stderr.on("data", keep);
			child.on("error", (error) => {
				clearTimeout(timer);
				reject(error);
			});
			child.on("close", (code) => {
				clearTimeout(timer);
				resolve({ code, text });
			});
			child.stdin.on("error", () => {
				// The CLI ended early; the close handler reports why.
			});
			child.stdin.end(brief);
		});
		const session = /session id: ([0-9a-f-]+)/.exec(log.text)?.[1];
		const folder =
			session &&
			join(process.env.CODEX_HOME ?? join(homedir(), ".codex"), "generated_images", session);
		const newest =
			folder && existsSync(folder)
				? readdirSync(folder)
						.filter((name) => name.endsWith(".png"))
						.map((name) => join(folder, name))
						.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]
				: undefined;
		if (!newest) raise(log.text.split("\n").slice(-12).join("\n"), "No picture came back");
		copyFileSync(newest, out);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

export async function makeCover(
	db: Db,
	coverId: number,
	context: { essay: string; neighbours: string },
): Promise<void> {
	const cover = db.select().from(covers).where(eq(covers.id, coverId)).get();
	if (!cover || cover.file) return;
	const dir = coversDir(cover.essayId);
	const png = join(dir, `${coverId}.png`);
	const parent = cover.parentId ? join(dir, `${cover.parentId}.png`) : null;
	if (!existsSync(png)) {
		if (parent) await draw(cover.brief, [parent], png);
		else {
			const refs = join(dir, "refs");
			mkdirSync(refs, { recursive: true });
			const files = REFERENCES.filter((name) => existsSync(join(images(), name))).map((name) => {
				const file = join(refs, `${name.replace(/^.*\//, "").replace(/\.webp$/, "")}.png`);
				if (!existsSync(file)) magick([join(images(), name), "-alpha", "off", file]);
				return file;
			});
			await draw(cover.brief, files, png);
		}
	}
	const look = (picture: string) => {
		// What the front page shows of it: the middle, five wide and two high.
		const crop = join(dir, "crop.png");
		magick([picture, "-resize", "1500x", "-gravity", "center", "-crop", "1500x600+0+0", crop]);
		return askClaude({
			what: "Looking at the cover",
			prompt: "omslag-kontroll.md",
			inputs: {
				picture,
				front_page_crop: crop,
				essay: `${context.essay}\n\nThe brief:\n${cover.brief}`,
				neighbour_covers: context.neighbours,
			},
			schema: CoverCheck,
			tools: ["Read"],
			effort: "medium",
		});
	};
	let seen = await look(png);
	// Faults that can be named are corrected once before the owner sees the picture. The
	// first one is kept beside it, and stays in use if the correction did more harm than good.
	const serious = (check: CoverCheck) => check.problems.filter((p) => p.serious).length;
	if (serious(seen) > 0) {
		const second = join(dir, `${coverId}-2.png`);
		if (!existsSync(second))
			await draw(editBrief(seen.problems.map((p) => `- ${p.detail}`).join("\n")), [png], second);
		const again = await look(second);
		if (serious(again) <= serious(seen)) {
			renameSync(png, join(dir, `${coverId}-1.png`));
			renameSync(second, png);
			seen = again;
		}
	}
	const file = `${coverId}.webp`;
	// The size of the published covers. Nothing is cropped: the site cuts its own cards.
	magick([png, "-alpha", "off", "-resize", "1672x1672>", "-quality", "82", join(dir, file)]);
	db.update(covers)
		.set({ file, check: seen, alt: seen.alt || cover.alt, status: "ready", error: "" })
		.where(eq(covers.id, coverId))
		.run();
}

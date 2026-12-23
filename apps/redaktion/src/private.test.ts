import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

/**
 * The repository is public. The owner's comments, the drafts and the rejected ideas are
 * not, so none of them may be in a tracked or staged file.
 */
const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const git = (...args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8" });

it("tracks no database, draft or private import", () => {
	const files = git("ls-files", "-co", "--exclude-standard").stdout.split("\n");
	const kept = files.filter((f) =>
		/(^|\/)(redaktion.*\.db|day-one\.json|\.data\/|outbox\/|web\.env|worker\.env|firewall\.nft)/.test(
			f,
		),
	);
	expect(kept).toEqual([]);
});

const imported = join(homedir(), ".local/share/islam-redaktion/day-one.json");
it.skipIf(!existsSync(imported))("quotes nothing the owner has said in private", () => {
	const { cases } = JSON.parse(readFileSync(imported, "utf8")) as {
		cases: Array<{ comment?: string }>;
	};
	const said = cases.flatMap((c) => (c.comment && c.comment.length > 24 ? [c.comment] : []));
	expect(said.length).toBeGreaterThan(0);
	const args = said.flatMap((s) => ["-e", s]);
	expect(git("grep", "-liF", ...args, "--", "apps/redaktion", "packages", "scripts").stdout).toBe(
		"",
	);
});

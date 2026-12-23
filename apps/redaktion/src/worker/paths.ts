import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findDataDir } from "@islam-se/orchestrator";
import { dataDir } from "../db/client.ts";

const here = dirname(fileURLToPath(import.meta.url));

/** The checkout this code runs from: prompts, checkers and the MCP server. */
export const appRoot = resolve(process.env.REDAKTION_ROOT ?? join(here, "../../../.."));
export const promptsDir = join(appRoot, "packages/orchestrator/prompts");
export const newPrompts = join(promptsDir, "redaktion");
export const mcpConfig = join(appRoot, ".mcp.json");

/** The clone of the public repository: published essays and their pictures. */
export const articlesDir = () => join(findDataDir(), "articles");
export const publicRepo = () => dirname(findDataDir());

export const runsDir = () => made(resolve(process.env.REDAKTION_RUNS ?? join(dataDir(), "runs")));
export const coversDir = (essayId: number) => made(join(dataDir(), "covers", String(essayId)));

function made(dir: string): string {
	if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o2770 });
	return dir;
}

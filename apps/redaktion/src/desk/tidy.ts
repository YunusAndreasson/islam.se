import { renumberFootnotes } from "@islam-se/orchestrator/dist/text-patches.js";
import { cleanBody } from "./article.ts";

/** A text ready to be a version: clean, with its notes numbered in order and none left over. */
export const tidy = (body: string): string =>
	// Cleaned again after: a dropped note leaves its blank lines behind.
	cleanBody(renumberFootnotes(cleanBody(body)).body);

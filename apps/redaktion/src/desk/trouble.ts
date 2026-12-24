/** What went wrong, in words the owner can do something with. */

/** What the server answers a request that has no session. */
export const NO_SESSION = "Log in first.";

export type Trouble = "line" | "session" | "other";
/** The browsers' own words for a request that never arrived. */
const NO_LINE = /failed to fetch|networkerror|network error|load failed|fetch failed/i;

const wordsOf = (error: unknown) => (error instanceof Error ? error.message : "").trim();

export function troubleOf(error: unknown): Trouble {
	const words = wordsOf(error);
	if (NO_LINE.test(words)) return "line";
	return words === NO_SESSION ? "session" : "other";
}

/** The sentences the input check was given, out of the list it throws. */
function refusals(words: string): string[] {
	if (!words.startsWith("[")) return [];
	try {
		const issues: unknown = JSON.parse(words);
		if (!Array.isArray(issues)) return [];
		return [...new Set(issues.map((i) => String(i?.message ?? "")).filter(Boolean))];
	} catch {
		return [];
	}
}

export function inWords(error: unknown): string {
	const trouble = troubleOf(error);
	if (trouble === "line")
		return "The desk cannot be reached. What you wrote is still here. Try again in a moment.";
	if (trouble === "session")
		return "You have been logged out. Log in in another tab, then try again here.";
	const words = wordsOf(error);
	const said = refusals(words);
	if (said.length) return said.join(" ");
	// A TypeError is the page tripping over the answer, and says nothing to a reader.
	return words && !(error instanceof TypeError)
		? `The server could not do it. Try again. Its own words: ${words.slice(0, 300)}`
		: "The server could not do it. Try again.";
}

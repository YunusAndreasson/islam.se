import { expect, it } from "vitest";
import { z } from "zod";
import { inWords, NO_SESSION, troubleOf } from "./trouble.ts";

it("tells a lost line, a lost session and a crash apart, in sentences", () => {
	expect(troubleOf(new TypeError("Failed to fetch"))).toBe("line");
	expect(troubleOf(new TypeError("NetworkError when attempting to fetch resource."))).toBe("line");
	expect(troubleOf(new Error(NO_SESSION))).toBe("session");
	expect(inWords(new Error(NO_SESSION))).toMatch(/Log in in another tab/);
	expect(inWords(new Error("database is locked"))).toMatch(/could not.*database is locked/);
	expect(inWords(undefined)).toBe("The server could not do it. Try again.");
});
it("shows the sentences of the input check and never its own notation", () => {
	const input = z.object({
		title: z.string().trim().min(1, "Give it a name."),
		text: z.string().max(2, "Shorten it."),
	});
	const { error } = input.safeParse({ title: " ", text: "abc" });
	expect(inWords(new Error(error?.message))).toBe("Give it a name. Shorten it.");
	expect(inWords(new Error("[not a list"))).toContain("[not a list");
});

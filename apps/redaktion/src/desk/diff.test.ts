import { expect, it } from "vitest";
import { diffWords } from "./diff.ts";

it("shows only the words that changed, and loses nothing", () => {
	const [before, after] = [
		"Skälen var av det slag som går att räkna på.",
		"Skälen var ekonomiska.",
	];
	const pieces = diffWords(before, after);
	expect(pieces[0]).toEqual({ kind: "same", text: "Skälen var " });
	const side = (kind: string) =>
		pieces
			.filter((p) => p.kind === "same" || p.kind === kind)
			.map((p) => p.text)
			.join("");
	expect(side("gone")).toBe(before);
	expect(side("new")).toBe(after);
	expect(
		diffWords("Natten till fredagen den 20 juni", "En natt i juni").map((p) => p.kind),
	).toEqual(["gone", "new", "same"]);
	expect(diffWords("a", "")).toEqual([{ kind: "gone", text: "a" }]);
});

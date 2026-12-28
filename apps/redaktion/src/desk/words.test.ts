import { expect, it } from "vitest";
import { houseWords, stillUnknown, swedishPart } from "./words.ts";

const house = houseWords([
	"En fatwa, två fatwa. Fatwa! Den hanafitiska skolan, hanafitiska lärda och hanafitiska böcker.",
	"Styrt, styrt och styrt. Ett enda felstafat ord.",
]);
const dictionary = new Set(["styrt", "väljarna", "instanser", "ord"]);
const misspelled = (word: string) => !dictionary.has(word);
const check = (...words: string[]) => stillUnknown(words, house, misspelled);

it("accepts what the site prints and compounds built on it", () => {
	expect(check("hanafitiska", "fatwainstanser")).toEqual([]);
});
it("still stops two words run together, and a word printed once", () => {
	expect(check("styrtväljarna", "felstafat", "fatwaxyzq")).toEqual([
		"styrtväljarna",
		"felstafat",
		"fatwaxyzq",
	]);
});
it("leaves titles in notes alone, and checks a quotation in the text", () => {
	const text =
		'Han sade "felstafat".[^1]\n\n[^1]: Smith, "Family typology", *Journal of Law*, s. 3.';
	expect(swedishPart(text)).toContain("felstafat");
	expect(swedishPart(text)).toContain("s. 3");
	expect(swedishPart(text)).not.toMatch(/typology|Journal/);
});

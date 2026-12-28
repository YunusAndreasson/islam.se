import { describe, expect, it } from "vitest";
import { verseInAttribution, verseInNote } from "./verse-citation";

describe("verseInNote", () => {
	it.each([
		["Koranen, Yūnus 10:36.", "10:36", "Yūnus"],
		["Koranen, al-Muʾminūn 23:99–100.", "23:99-100", "al-Muʾminūn"],
		["Se sura al-Baqara 2:255, i Bernströms översättning.", "2:255", "al-Baqara"],
		["Koranen 7:187.", "7:187", ""],
		["Koranen 2:36 (al-Baqara).", "2:36", ""],
		["Koranen, 30:21.", "30:21", ""],
	])("reads %s", (note, ayahKey, refName) => {
		expect(verseInNote(note)).toEqual({ ayahKey, refName });
	});

	it("leaves a commentary on a verse alone", () => {
		expect(verseInNote("Al-Qurṭubī, al-Jāmiʿ 12:317, om Koranen 24:61.")).toBeNull();
	});
});

describe("verseInAttribution", () => {
	it.each([
		["»SÄG: Han är Gud – En«\n— Koranen 112:1–4", "112:1-4"],
		["»…«\n— Koranen 2:255 (del av versen)", "2:255"],
	])("reads the closing line of %j", (quotation, key) => {
		expect(verseInAttribution(quotation)).toBe(key);
	});

	it("does not take a verse named inside the quotation for its source", () => {
		expect(verseInAttribution("Han läste — Koranen 2:255 och somnade.")).toBeNull();
	});
});

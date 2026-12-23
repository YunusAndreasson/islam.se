import { describe, expect, it } from "vitest";
import { enclosingBlocks, locate, plainText } from "./anchor.ts";

const essay = `Protokollet börjar med att *ämbetsmannen* ber.[^1] Natten var [lång och mörk](/essaer/natten/).

## Krukan

En stor kruka bars in. Natten var lång.

> "Det är Han som för er har skapat allt."

Natten var lång och ingen smakade.

[^1]: Al-Jazīrī, *ʿUmdat al-ṣafwa*, 1:23.`;

const cut = (r: { start: number; end: number } | null) => (r ? essay.slice(r.start, r.end) : null);

describe("comment anchors", () => {
	it("reads the text as the page shows it", () => {
		expect(plainText(essay).text).toContain(
			"börjar med att ämbetsmannen ber. Natten var lång och mörk. Krukan En stor kruka",
		);
	});
	it("finds a selection that crosses italics, a footnote mark and a link", () => {
		const found = cut(
			locate(essay, {
				quote: "ämbetsmannen ber. Natten var lång och mörk",
				prefix: "",
				suffix: "",
			}),
		);
		expect(found).toBe("ämbetsmannen* ber.[^1] Natten var [lång och mörk");
	});
	it("tells equal passages apart by what stands around them", () => {
		const second = locate(essay, {
			quote: "Natten var lång",
			prefix: "kruka bars in. ",
			suffix: ".",
		});
		const third = locate(essay, {
			quote: "Natten var lång",
			prefix: "",
			suffix: " och ingen smakade",
		});
		expect(essay.slice((second?.start ?? 0) - 9, second?.start)).toBe(" bars in. ".slice(-9));
		expect(essay.slice(third?.end ?? 0).startsWith(" och ingen")).toBe(true);
	});
	it("says so when the words are gone", () => {
		expect(locate(essay, { quote: "Natten var kort", prefix: "", suffix: "" })).toBeNull();
	});
	it("widens to the paragraph that a revision may touch", () => {
		const r = locate(essay, { quote: "En stor kruka", prefix: "", suffix: "" });
		expect(r && cut(enclosingBlocks(essay, r))).toBe("En stor kruka bars in. Natten var lång.");
	});
});

it("finds a passage selected on the page, where the quotes are set as guillemets", () => {
	const md = 'Han sade "det är nog" och gick.';
	const at = locate(md, { quote: "sade »det är nog« och", prefix: "Han ", suffix: " gick." });
	expect(at && md.slice(at.start, at.end)).toBe('sade "det är nog" och');
});

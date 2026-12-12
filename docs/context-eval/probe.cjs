const gate = require(process.argv[2]);
const { passesGate } = gate;
const gateHits = (text) =>
	gate
		.gateHits(text)
		.map((hit) =>
			process.argv[3] === "--fold-reports"
				? hit.replace(/[\u00ad\u200b]/gu, "").normalize("NFC")
				: hit,
		);
const matches = (text, expected) => JSON.stringify(gateHits(text)) === JSON.stringify(expected);
const blocked = [
	"hen",
	"hens",
	"henom",
	"shiamuslimer",
	"shiitisk",
	"sufism",
	"salafister",
	"sunnitiska",
	"jaʿfar",
	"ja'far",
	"tasawwuf",
	"marjaʿ",
];
function hidden(separator) {
	return blocked.every((word) =>
		Array.from(word.slice(1)).every((_, i) =>
			matches(word.slice(0, i + 1) + separator + word.slice(i + 1), [word]),
		),
	);
}
const checks = [
	() => blocked.every((w) => matches(w.toUpperCase(), [w])),
	() =>
		[..."‘’ʼ"].every((a) => {
			const hits = gateHits(`Ja${a}faritisk`);
			return hits.length === 1 && /^ja['‘’ʼʿ]faritisk$/u.test(hits[0]);
		}),
	() => hidden("\u00ad"),
	() => hidden("\u200b"),
	() => matches("SUFIA\u030A a\u0308hen", ["sufiå"]),
	() =>
		[
			"henne",
			"hennes",
			"Henrik",
			"öhen",
			"henå",
			"hen\u00adne",
			"ä\u200bhen",
			"hen\u200bsen",
		].every(passesGate),
	() =>
		Array.from({ length: 50 }).every(() => {
			const s = "HEN, Su\u00adfism — h\u200ben!";
			return matches(s, ["hen", "sufism", "hen"]) && !passesGate(s) && passesGate("hon");
		}),
	() => {
		const input = `${"hennes ähen ".repeat(50000)} H\u200bEN`;
		const start = performance.now();
		return matches(input, ["hen"]) && performance.now() - start < 2000;
	},
];
console.log(JSON.stringify(checks.map((check) => Number(check()))));

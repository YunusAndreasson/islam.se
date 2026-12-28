import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import { describeStops, placePage } from "./house-gate.js";

const scripts = fileURLToPath(new URL("../../../scripts/", import.meta.url));
let root: string;

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "house-gate-"));
	for (const file of ["check-house-style.py", "shia-sufi-omnamnanden.json"])
		cpSync(join(scripts, file), join(root, "scripts", file));
});
afterEach(() => rmSync(root, { recursive: true }));

const page = (body: string, faq = "Ja, enligt de fyra rättsskolorna.") =>
	`---\ntitle: "Prov"\nfaq:\n  - q: "Får man det?"\n    a: "${faq}"\n---\n\n${body}\n`;

it("puts a clean page in its collection", () => {
	const { filePath, stops } = placePage(root, "svar", "prov", page("De lärda är eniga."));
	expect(stops).toEqual([]);
	expect(filePath).toBe(join(root, "data/svar/prov.md"));
	expect(readFileSync(filePath, "utf-8")).toContain("De lärda är eniga.");
});

it.each([
	["a shia ruling", page("Enligt shiitisk rätt är det tillåtet."), "shia-sufi-omnamnande"],
	["a sufi authority", page("Ibn ʿArabī avgör frågan."), "sufi-auktoritet"],
	["a fifth school in the FAQ", page("Text.", "De fem rättsskolorna tillåter det."), "fem-skolor"],
])("keeps %s out of the collection", (_, content, rule) => {
	for (const collection of ["svar", "fordjupning"] as const) {
		const placed = placePage(root, collection, "prov", content);
		expect(placed.stops.map((s) => s.rule)).toEqual([rule]);
		expect(existsSync(join(root, "data", collection, "prov.md"))).toBe(false);
		expect(existsSync(placed.filePath)).toBe(true);
		expect(describeStops(placed)).toContain(rule);
	}
});

it("throws rather than letting a page through unread", () => {
	rmSync(join(root, "scripts"), { recursive: true });
	expect(() => placePage(root, "svar", "prov", page("De lärda är eniga."))).toThrow(/did not run/);
	expect(existsSync(join(root, "data/svar/prov.md"))).toBe(false);
});

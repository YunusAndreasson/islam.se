import { expect, it } from "vitest";
import { renderEssay } from "./render.ts";

it("sets quotes and notes, and keeps link titles whole", () => {
	const { html, notes } = renderEssay(
		'Han sade "nog"[^b] i ["Hemma"](/hemma/ "titel").\n\n> "Vers"[^a]\n\n[^a]: Koranen 2:1.\n[^b]: Se *Bok*, s. 3.\n',
	);
	expect(html).toContain("»nog«<sup");
	expect(html).toContain(
		'<a href="https://islam.se/hemma/" target="_blank" rel="noreferrer">»Hemma«</a>',
	);
	expect(notes.map((n) => n.html)).toEqual(["Se <em>Bok</em>, s. 3.", "Koranen 2:1."]);
});

it("shows markup from a model as text and drops links that run code", () => {
	const { html } = renderEssay(
		"<script>alert(1)</script>\n\nEtt <img src=x onerror=alert(1)> och [x](javascript:alert(1)) och ![<b>](y).",
	);
	expect(html).not.toMatch(/<(script|img|b)\b/);
	expect(html).not.toContain("javascript:");
	expect(html).toContain("&lt;script&gt;");
});

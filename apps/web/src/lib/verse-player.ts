import { type Segment, setVerse } from "./arabic";
import { type HastElement, h } from "./figure/hast";
import { citeKey, parseVerseKey } from "./verse-citation";

/** One entry of data/quran-verses.json, which `pnpm sync-verses` writes. */
export interface RecitedVerse {
	/** Uthmani text, one ayah a line. */
	textArabic: string;
	audioFile: string;
	/** Empty where the recording has no word timing: the verse plays without the light. */
	segments: Segment[];
	reciter: string;
}

const icon = (className: string, shapes: HastElement[]): HastElement =>
	h(
		"svg",
		{
			className,
			width: 13,
			height: 13,
			viewBox: "0 0 18 18",
			fill: "currentColor",
			"aria-hidden": "true",
		},
		shapes,
	);

/**
 * The recitation player under a quoted verse, built once for both places it is set: the
 * markdown (plugins/rehype-quran-verse) and a hand-composed page (QuranVerse.astro).
 * scripts/quran-player.ts drives it and styles/quran-verse.css dresses it. The Swedish is
 * left out on purpose: the prose above has just quoted it.
 *
 * @param name The sura as the page's own text spells it, or nothing where it gives digits
 *   only: one more way to write al-Māʾida is worse than none.
 * @param cited The quotation above already ends »— Koranen 2:255«, so the line names who
 *   recites instead of giving the reference a second time.
 */
export function versePlayer(
	key: string,
	verse: RecitedVerse,
	{ name = "", cited = false }: { name?: string; cited?: boolean } = {},
): HastElement {
	const cite = citeKey(key);
	return h("figure", { className: "quran-verse" }, [
		h(
			"p",
			{
				className: "qv-arabic",
				dir: "rtl",
				lang: "ar",
				"data-segments": JSON.stringify(verse.segments),
			},
			setVerse(verse.textArabic, parseVerseKey(key).from).map((t) =>
				t.word === null
					? h("span", { className: t.ayahEnd ? "qv-end" : "qv-waqf" }, [t.text + t.after])
					: h("span", { className: "qv-w", "data-w": t.word }, [t.text + t.after]),
			),
		),
		h("figcaption", { className: "qv-meta" }, [
			h(
				"button",
				{
					type: "button",
					className: "qv-play",
					"data-audio": verse.audioFile,
					"aria-label": `Lyssna på Koranen${name && `, ${name}`} ${cite}, reciterad av ${verse.reciter}`,
				},
				[
					icon("qv-icon-play", [h("path", { d: "M4 2.5v13l11-6.5z" })]),
					icon("qv-icon-pause", [
						h("rect", { x: 4, y: 2, width: 3.5, height: 14, rx: 0.5 }),
						h("rect", { x: 10.5, y: 2, width: 3.5, height: 14, rx: 0.5 }),
					]),
				],
			),
			h("span", { className: "qv-cite label" }, [
				cited ? `Recitation: ${verse.reciter}` : `Koranen · ${name && `${name} `}${cite}`,
			]),
		]),
	]);
}

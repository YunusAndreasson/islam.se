/**
 * How the texts cite the Quran, read in one place. The page that sets the players
 * (plugins/rehype-quran-verse) and the script that fetches their data (scripts/sync-verses)
 * each had patterns of their own, and they parted: the script read a footnote's »23:99–100«
 * as 23:99, so a range in a footnote never got the recitation the page looked up.
 */

/** A verse as a text cites it: »2:255« or »112:1-4«, and the sura's name as the text spells it. */
export interface VerseCitation {
	ayahKey: string;
	/** Empty where the text gives digits only. */
	refName: string;
}

const REF = String.raw`(\d{1,3}):(\d{1,3})(?:\s*[–—-]\s*(\d{1,3}))?`;

/** Footnotes: »Koranen, Yūnus 10:36.« or »sura al-Baqara 2:255«, anywhere in the note. */
const NAMED_NOTE = new RegExp(String.raw`(?:Koranen,\s*|sura\s+)([^\d\n]{1,40}?)\s*${REF}`);
/** »Koranen 7:187.« Only where the note opens with it: further in, digits alone say what a
 *  commentary is about (»al-Qurṭubī 12:317, om Koranen 24:61«), and the words quoted in the
 *  text are the commentator's. */
const BARE_NOTE = new RegExp(String.raw`^\s*Koranen,?\s+${REF}`);

/** The line that closes a quotation: »— Koranen 112:1–4«. The answer pages cite this way.
 *  Anchored to the end, so a verse named mid-quotation is not read as its source. */
const ATTRIBUTION = new RegExp(String.raw`[—–-]\s*Koranen\s+${REF}(?:\s*\([^)]*\))?[\s.]*$`);

/** »2:255« for one ayah, »112:1-4« for a range: the key quran-verses.json is written under. */
function verseKey(surah: string, from: string, to?: string): string {
	return to && Number(to) > Number(from) ? `${surah}:${from}-${to}` : `${surah}:${from}`;
}

/** The key as a page writes it: an en dash in a range. */
export const citeKey = (key: string): string => key.replace("-", "–");

/** The key's parts. `to` equals `from` for a single ayah. */
export function parseVerseKey(key: string): { surah: number; from: number; to: number } {
	const m = /^(\d+):(\d+)(?:-(\d+))?$/.exec(key);
	if (!m) throw new Error(`Not a verse key: ${key}`);
	const from = Number(m[2]);
	return { surah: Number(m[1]), from, to: m[3] ? Number(m[3]) : from };
}

/** The verse a footnote cites, if it cites one. */
export function verseInNote(note: string): VerseCitation | null {
	const named = NAMED_NOTE.exec(note);
	if (named) {
		const [, name = "", surah, from, to] = named;
		if (surah && from) {
			return {
				ayahKey: verseKey(surah, from, to),
				refName: name.trim().replace(/[.,;:]+$/, ""),
			};
		}
	}
	const [, surah, from, to] = BARE_NOTE.exec(note) ?? [];
	return surah && from ? { ayahKey: verseKey(surah, from, to), refName: "" } : null;
}

/** The verse a quotation's closing line names, if it names one. */
export function verseInAttribution(quotation: string): string | null {
	const [, surah, from, to] = ATTRIBUTION.exec(quotation.trim()) ?? [];
	return surah && from ? verseKey(surah, from, to) : null;
}

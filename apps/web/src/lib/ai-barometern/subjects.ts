/** Where the statements of a set are one sentence about different subjects, the words that
 *  differ, so they can be set in bold: [»Palestinierna«, » har rätt till väpnat motstånd«].
 *  Only a short differing opening before a shared rest of three words or more counts; a
 *  rule and its case (»Kina har spärrat in …« against »Kinas behandling … är ett
 *  folkmord«) are two sentences and are set plain. */
export function subjects(shorts: readonly string[]): { subject: string; rest: string }[] | null {
	if (shorts.length < 2) return null;
	const words = shorts.map((t) => t.split(" "));
	const shortest = Math.min(...words.map((w) => w.length));
	let shared = 0;
	while (
		shared < shortest - 1 &&
		words.every((w) => w.at(-1 - shared) === words[0]?.at(-1 - shared))
	) {
		shared++;
	}
	if (shared < 3 || words.some((w) => w.length - shared > 3)) return null;
	return words.map((w) => ({
		subject: w.slice(0, w.length - shared).join(" "),
		rest: ` ${w.slice(w.length - shared).join(" ")}`,
	}));
}

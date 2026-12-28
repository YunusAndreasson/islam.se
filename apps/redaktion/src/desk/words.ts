/**
 * The spelling guard knows the dictionary, and the dictionary does not know »hanafitisk« or
 * »fatwa«. What the site has printed several times is spelled right, and so is a compound
 * that begins with such a word and ends with one the dictionary has.
 */
export function houseWords(texts: string[], least = 3): Set<string> {
	const count = new Map<string, number>();
	for (const text of texts)
		for (const word of text.toLowerCase().match(/[a-zåäöéü]+/g) ?? [])
			count.set(word, (count.get(word) ?? 0) + 1);
	return new Set([...count].filter(([, n]) => n >= least).map(([word]) => word));
}

export function stillUnknown(
	words: string[],
	house: Set<string>,
	misspelled: (word: string) => boolean,
): string[] {
	return words.filter((word) => {
		if (house.has(word)) return false;
		for (let cut = 4; cut <= word.length - 4; cut++) {
			const head = word.slice(0, cut);
			// A head the dictionary knows proves nothing: »styrtväljarna« is two words run together.
			if (house.has(head) && misspelled(head) && !misspelled(word.slice(cut))) return false;
		}
		return true;
	});
}

/**
 * The words that are meant to be Swedish. A note names works in other languages, in italics
 * or between quotation marks. In the running text a quotation is Swedish and is checked.
 */
export const swedishPart = (text: string): string =>
	text
		.replace(/\*[^*\n]+\*/g, " ")
		.replace(/^\[\^[^\]]+\]:.*$/gm, (note) => note.replace(/["”“][^"”“\n]*["”“]/g, " "));

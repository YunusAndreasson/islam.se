import { fold } from "../search-text";

export interface PlaceSearchEntry {
	name: string;
	county: string;
	href: string;
}

/** Sort once at build time so typing never has to sort the matching places. */
export function orderPlaces(entries: readonly PlaceSearchEntry[]) {
	const collator = new Intl.Collator("sv");
	return entries.toSorted((a, b) => collator.compare(a.name, b.name));
}

/** The directory arrives in Swedish name order. Preserve that order within each rank. */
export function createPlaceSearch(entries: readonly PlaceSearchEntry[]) {
	const prepared = entries.map((entry) => ({
		entry,
		name: fold(entry.name),
		text: fold(`${entry.name} ${entry.county}`),
	}));
	return (query: string): PlaceSearchEntry[] => {
		const q = fold(query.trim());
		if (!q) return [];
		const words = q.split(/\s+/);
		const exact: PlaceSearchEntry[] = [];
		const prefixes: PlaceSearchEntry[] = [];
		const others: PlaceSearchEntry[] = [];
		for (const { name, text, entry } of prepared) {
			if (!words.every((word) => text.includes(word))) continue;
			if (name === q) exact.push(entry);
			else if (name.startsWith(q)) prefixes.push(entry);
			else others.push(entry);
		}
		return exact.concat(prefixes, others);
	};
}

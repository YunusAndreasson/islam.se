export interface Link {
	url: string;
	name: string;
}

/** Cuts a text at its links: `[name](url)` keeps its name, a bare address gets its host's. */
export function splitLinks(text: string): (string | Link)[] {
	const out: (string | Link)[] = [];
	let from = 0;
	for (const m of text.matchAll(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s»«<>]+/g)) {
		// A full stop or a bracket after a bare address belongs to the sentence.
		const url = m[2] ?? m[0].replace(/[.,;:)\]]+$/, "");
		if (!URL.canParse(url)) continue;
		out.push(text.slice(from, m.index));
		out.push({ url, name: m[1] ?? new URL(url).hostname.replace(/^www\./, "") });
		from = m.index + (m[2] ? m[0].length : url.length);
	}
	out.push(text.slice(from));
	return out.filter((part) => part !== "");
}

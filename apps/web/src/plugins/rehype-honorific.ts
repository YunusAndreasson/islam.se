import { HONORIFICS } from "../lib/honorific";
import {
	childrenOf,
	type HastChild,
	type HastElement,
	type HastNode,
	isElement,
	isText,
} from "./hast";

/**
 * rehype-honorific: wraps Islamic honorific Unicode characters in
 * <span class="honorific honorific--swt|saw"> as proper hAST nodes, and
 * appends ﷺ after the Prophet's name where the author did not write it.
 *
 * Must run as rehype (not remark) because remark raw HTML nodes
 * get sanitized by rehype-raw, stripping extra classes/attributes.
 *
 * Targets:
 *   ﷻ  U+FDFB  (jalla jalaluhu)
 *   ﷺ  U+FDFA  (sallallahu alayhi wa salam)
 *
 * Only the Swedish spelling "Muhammed" triggers insertion. The transliterated
 * "Muhammad" is ambiguous in this corpus — Muhammad Sālih al-Munajjid,
 * Muhammad XII of Granada, "Muhammad bin ..." — so it is left alone.
 *
 * TRAP: "Muhammed Knut Bernström" is the Swedish Quran translator, not the
 * Prophet. Any further person whose given name is spelled the Swedish way must
 * be added to NAME_FOLLOWERS or they will be given the honorific.
 */

const SAW = "ﷺ";
const SWT = "ﷻ";

/** Honorific glyph, or the Prophet's name in its Swedish spelling. */
const TOKEN_RE = /([ﷻﷺ])|\b(Muhammeds?)\b/g;

/** Next word that means this "Muhammed" is somebody else. */
const NAME_FOLLOWERS = /^\s+(Knut)\b/;

/** Already carries the honorific — the glyph is picked up on the next match. */
const ALREADY_HONOURED = new RegExp(`^\\s*${SAW}`);

/** Reproduced verbatim: nothing is added, and nothing is wrapped. */
const SKIP_TAGS = new Set(["code", "pre", "sup", "script", "style"]);

/** ⚠️ Quotations and headings never get an ADDED honorific — a quote is reproduced as
 *  written — but a glyph the author DID write still has to be wrapped. Skipping these
 *  subtrees outright dropped `.honorific` from the ﷺ/ﷻ inside the blockquotes of 20
 *  essays: full-size ligature in body ink, no aria-label, no tooltip. Suppress the
 *  insertion, not the walk. */
const NO_INSERT_TAGS = new Set(["blockquote", "h1", "h2", "h3", "h4", "h5", "h6"]);

function honorificNode(glyph: string): HastElement {
	const code = glyph === SWT ? "swt" : "saw";
	const meaning = HONORIFICS[code];
	return {
		type: "element",
		tagName: "span",
		properties: {
			className: ["honorific", `honorific--${code}`],
			role: "img",
			"aria-label": meaning.sv,
			"data-tip": meaning.tip,
			// -1, not 0: tap focuses the glyph so the tooltip can open on touch,
			// without putting 143 stops into an essay's tab order.
			tabIndex: -1,
		},
		children: [{ type: "text", value: glyph }],
	};
}

/** The text with its honorifics set, or null when it needs none. */
function splitText(value: string, insert: boolean): HastChild[] | null {
	TOKEN_RE.lastIndex = 0;
	if (!TOKEN_RE.test(value)) return null;
	TOKEN_RE.lastIndex = 0;

	const parts: HastChild[] = [];
	let last = 0;
	let changed = false;
	let m: RegExpExecArray | null = TOKEN_RE.exec(value);

	while (m !== null) {
		if (m.index > last) {
			parts.push({ type: "text", value: value.slice(last, m.index) });
		}
		last = m.index + m[0].length;

		if (m[1]) {
			parts.push(honorificNode(m[1]));
			changed = true;
		} else {
			parts.push({ type: "text", value: m[2] ?? "" });
			const rest = value.slice(last);
			if (insert && !(ALREADY_HONOURED.test(rest) || NAME_FOLLOWERS.test(rest))) {
				parts.push({ type: "text", value: " " });
				parts.push(honorificNode(SAW));
				changed = true;
			}
		}

		m = TOKEN_RE.exec(value);
	}

	if (!changed) return null;

	if (last < value.length) {
		parts.push({ type: "text", value: value.slice(last) });
	}

	return parts;
}

function walk(node: HastNode, insert: boolean): void {
	const children = childrenOf(node);
	for (let i = 0; i < children.length; i++) {
		const child = children[i];
		if (!child) continue;
		if (isText(child)) {
			const parts = splitText(child.value, insert);
			if (!parts) continue;
			children.splice(i, 1, ...parts);
			i += parts.length - 1;
		} else if (isElement(child)) {
			if (SKIP_TAGS.has(child.tagName)) continue;
			walk(child, insert && !NO_INSERT_TAGS.has(child.tagName));
		}
	}
}

export function rehypeHonorific() {
	return (tree: HastNode) => walk(tree, true);
}

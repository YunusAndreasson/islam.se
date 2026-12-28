import type { Nodes } from "mdast";
import { headlines } from "../lib/headlines";

/**
 * remark-headline-links: an internal link whose text is a manuscript title shows the
 * headline that page is published under. Must run before remark-smartypants, which
 * would change the quotation marks inside a title and break the exact match.
 */
export function remarkHeadlineLinks() {
	return (tree: Nodes) => visit(tree);
}

function visit(node: Nodes): void {
	if (!("children" in node)) return;
	const [text, ...rest] = node.children;
	if (node.type === "link" && node.url.startsWith("/") && text?.type === "text" && !rest.length) {
		const headline = headlines.get(text.value);
		if (headline) text.value = headline;
	}
	for (const child of node.children) visit(child);
}

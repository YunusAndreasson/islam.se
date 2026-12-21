import { headlines } from "../lib/headlines";

interface MdastNode {
	type: string;
	url?: string;
	value?: string;
	children?: MdastNode[];
}

/**
 * remark-headline-links: an internal link whose text is a manuscript title shows the
 * headline that page is published under. Must run before remark-smartypants, which
 * would change the quotation marks inside a title and break the exact match.
 */
export function remarkHeadlineLinks() {
	return (tree: unknown) => visit(tree as MdastNode);
}

function visit(node: MdastNode): void {
	const [text, ...rest] = node.children ?? [];
	if (node.type === "link" && node.url?.startsWith("/") && text?.type === "text" && !rest.length) {
		const headline = headlines.get(text.value ?? "");
		if (headline) text.value = headline;
	}
	for (const child of node.children ?? []) visit(child);
}

import type { Element, ElementContent, Nodes, RootContent, Text } from "hast";

/** Any node of an HTML tree, roots included. The shapes are the published ones (@types/hast),
 *  so a plugin sees the same tree that remark-rehype and Astro hand it. */
export type HastNode = Nodes;
export type HastElement = Element;
export type HastText = Text;
/** What may stand inside an element: anything but a root or a doctype. */
export type HastChild = ElementContent;

export const isElement = (node: HastNode): node is HastElement => node.type === "element";
export const isText = (node: HastNode): node is HastText => node.type === "text";

export function childrenOf(node: HastNode): (ElementContent | RootContent)[] {
	return "children" in node ? node.children : [];
}

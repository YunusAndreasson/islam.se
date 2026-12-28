/**
 * A HOVER RULE APPLIES WHERE A POINTER HOVERS.
 *
 * A finger does not hover, so a phone fakes it: `:hover` starts with the tap and stays on
 * whatever was tapped last. A pressed pill kept its lit border, a row its wash and a title
 * its underline until the reader touched something else, which reads as »chosen«. Phones get
 * their own answer to a press (layout.css, »Pressed«).
 *
 * Every rule with `:hover` is therefore moved under `@media (hover: hover)`, here and not
 * by hand in a hundred places, where one would sooner or later be forgotten. A list that
 * also names other states (`a:hover, a:focus-visible`, `a:is(:hover, :focus-visible)`)
 * keeps those for everyone. Specificity and order do not change, so on a device with a
 * mouse the page is the page as written.
 *
 * What a hover reveals must have another way in on a phone. All three on the site do: the
 * honorifics (`:focus`), a section's permalink and a code block's copy button
 * (`(hover: none)`).
 */
import type { AtRule, ChildNode, Container, Document, Plugin, Rule } from "postcss";

const HOVER = /:hover\b/;
/** A flat list of states with the hover among them. */
const STATES = /:is\(([^()]*:hover[^()]*)\)/;

/** What is left of a selector where nothing hovers; undefined if it was about the hover. */
function withoutHover(selector: string): string | undefined {
	if (!HOVER.test(selector)) return selector;
	const list = STATES.exec(selector);
	if (!list?.[1]) return undefined;
	const others = list[1].split(",").filter((state) => !HOVER.test(state));
	if (others.length === 0) return undefined;
	return withoutHover(selector.replace(list[0], `:is(${others.join(",").trim()})`));
}

/** Already inside a media query that asks about hovering, its own or this plugin's. */
function asked(rule: Rule): boolean {
	let node: Container<ChildNode> | Document | undefined = rule.parent;
	while (node && node.type !== "root" && node.type !== "document") {
		if (node.type === "atrule" && (node as AtRule).params.includes("hover")) return true;
		node = node.parent as Container<ChildNode> | undefined;
	}
	return false;
}

export function hoverWhereItHovers(): Plugin {
	return {
		postcssPlugin: "hover-where-it-hovers",
		Rule(rule, { AtRule: MediaRule }) {
			if (!HOVER.test(rule.selector) || asked(rule)) return;
			const everywhere = rule.selectors.flatMap((selector) => withoutHover(selector) ?? []);
			const media = new MediaRule({ name: "media", params: "(hover: hover)" });
			if (rule.source) media.source = rule.source;
			media.append(
				rule.clone({ selectors: rule.selectors.filter((selector) => HOVER.test(selector)) }),
			);
			rule.after(media);
			if (everywhere.length > 0) rule.selectors = everywhere;
			else rule.remove();
		},
	};
}

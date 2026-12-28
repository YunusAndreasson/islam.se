/**
 * Where a page's markdown twin lives: essays have a hand-authored /{slug}.md, every other
 * directory page gets /<path>/index.md from scripts/generate-markdown.ts, which only reads
 * index.html files (assert-full-build.mjs checks that each advertised twin exists). The 404
 * page's path is /404/ but it is written to 404.html, so it has none.
 */
export function markdownTwinPath(pathname: string, essaySlug?: string): string | undefined {
	if (essaySlug) return `/${essaySlug}.md`;
	if (pathname === "/404/" || !pathname.endsWith("/")) return undefined;
	return `${pathname}index.md`;
}

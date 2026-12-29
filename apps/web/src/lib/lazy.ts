/**
 * A value made the first time it is asked for, and kept.
 *
 * For Intl formatters in any module a browser loads. Making one looks like declaring a
 * constant and is not: the engine opens locale and time-zone data, 5 to 25 ms each on a
 * phone. Twelve of them stood at the top of modules the mast and the search dialog pull in
 * on every page, and cost 210 ms of a blocked main thread before anything had used most of
 * them (traced 2026-12-28).
 */
export function lazy<T>(make: () => T): () => T {
	let made: { value: T } | undefined;
	return () => {
		made ??= { value: make() };
		return made.value;
	};
}

import type { TodayView } from "./view.ts";

/**
 * What this browser last saw of the desk. When the line is down, or the session is over, the
 * frame stays up on it. In a file of its own, since the build puts a route's loader and its
 * page in two bundles and would give each a copy.
 */
export const last: { seen?: TodayView & { menu: boolean } } = {};

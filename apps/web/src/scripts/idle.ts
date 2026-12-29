type IdleWindow = Window & {
	requestIdleCallback?: (fn: () => void, options?: { timeout: number }) => number;
};

/** Run after the browser has finished the work the reader is waiting for. The timeout is
 *  the backstop for a tab that never goes idle; Safari has no rIC, hence the fallback. */
export function whenIdle(fn: () => void, timeout = 2000): void {
	const ric = (window as IdleWindow).requestIdleCallback;
	if (ric) ric(fn, { timeout });
	else setTimeout(fn, 200);
}

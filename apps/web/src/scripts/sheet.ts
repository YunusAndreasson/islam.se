/**
 * A dialog that is a sheet on a phone (dialog.css, »A sheet«): opened at the sheet, closed
 * when it has been pulled down to the empty screen above it, or when that is tapped. Over
 * 56.25rem there is no empty screen, and all of this rests.
 *
 *   <dialog class="fullscreen-dialog sheet"><div class="sheet-body">…</div></dialog>
 */

/** Where the sheet stands at rest: its top edge at the gap under the top of the screen, or,
 *  for one shorter than the screen, as far as the dialog scrolls. */
function restOf(dialog: HTMLDialogElement, body: HTMLElement): number {
	const gap = Number.parseFloat(getComputedStyle(body).scrollMarginBlockStart) || 0;
	return Math.min(body.offsetTop - gap, dialog.scrollHeight - dialog.clientHeight);
}

/** Puts the sheet at rest: its top in view, whatever it was scrolled to. */
export function restSheet(dialog: HTMLDialogElement): void {
	const body = dialog.querySelector<HTMLElement>(".sheet-body");
	if (!body) return;
	dialog.removeAttribute("data-held");
	dialog.scrollTo({ top: restOf(dialog, body), behavior: "instant" });
}

/** Opens the dialog and puts the focus where the caller wants it, with the sheet at rest. */
export function openSheet(dialog: HTMLDialogElement, focus: HTMLElement): void {
	dialog.showModal();
	focus.focus({ preventScroll: true });
	restSheet(dialog);
}

/** Binds the two ways out that are the sheet's own. `close` is the caller's. */
export function bindSheet(
	dialog: HTMLDialogElement,
	close: () => void,
	{ signal }: { signal?: AbortSignal } = {},
): void {
	const options = { passive: true, ...(signal && { signal }) };
	const sheet = () => {
		const body = dialog.querySelector<HTMLElement>(".sheet-body");
		return dialog.open && body && body.offsetTop > 0 ? body : null;
	};
	let rest = 0;
	let touched = false;
	let guarded = false;
	let still = 0;

	// A pull closes the sheet only if it began with the sheet at rest. One that began further
	// down is the reader going back up the list, and a quick flick ran on past the top and
	// closed it (found in Chrome on Android, 2026-12-23). So a list that has come to a stop
	// further down is held: the empty screen above it is taken away (dialog.css), and the top
	// of the list is the end of the scroll, with the platform's own way of saying so. Nothing
	// moves for the eye, as the scroll is set back by as much as was taken.
	const setHeld = (body: HTMLElement, held: boolean) => {
		if (dialog.hasAttribute("data-held") === held) return;
		const into = dialog.scrollTop - restOf(dialog, body);
		dialog.toggleAttribute("data-held", held);
		rest = restOf(dialog, body);
		dialog.scrollTo({ top: rest + into, behavior: "instant" });
	};
	const settle = () => {
		clearTimeout(still);
		still = window.setTimeout(() => {
			const body = sheet();
			if (!body || touched) return;
			const into = dialog.scrollTop - restOf(dialog, body);
			if (guarded && into < -1) {
				const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
				dialog.scrollBy({ top: -into, behavior: calm ? "instant" : "smooth" });
				settle();
				return;
			}
			guarded = false;
			setHeld(body, into > 4);
		}, 120);
	};
	dialog.addEventListener(
		"touchstart",
		(event) => {
			touched = true;
			const body = sheet();
			// Caught in the middle of a scroll, before it was held: such a pull may run past the
			// top, but it does not close, and the sheet is fetched back.
			if (body && event.touches.length === 1) {
				guarded = dialog.scrollTop > restOf(dialog, body) + 4;
			}
		},
		options,
	);
	for (const type of ["touchend", "touchcancel"] as const) {
		dialog.addEventListener(
			type,
			(event) => {
				touched = event.touches.length > 0;
				settle();
			},
			options,
		);
	}
	dialog.addEventListener(
		"scroll",
		() => {
			settle();
			const body = sheet();
			if (!body || guarded || dialog.hasAttribute("data-held")) return;
			// Out of sight is shut. The empty screen can be taller than the window (100lvh), so
			// that is not always at the very top of the scroll.
			if (dialog.scrollTop <= body.offsetTop - dialog.clientHeight + 1) close();
		},
		options,
	);
	dialog.addEventListener(
		"close",
		() => {
			touched = false;
			guarded = false;
			clearTimeout(still);
			dialog.removeAttribute("data-held");
		},
		options,
	);
	// The empty screen is as tall as the window, and an Android keyboard makes the window
	// lower: the sheet moved up by the difference, and the first results went in under the
	// search field. It is held where it stood, through a turn of the phone as well.
	const sized = new ResizeObserver(() => {
		const body = sheet();
		const before = rest;
		rest = body ? restOf(dialog, body) : 0;
		if (before > 0 && rest > 0 && rest !== before) {
			dialog.scrollBy({ top: rest - before, behavior: "instant" });
		}
	});
	sized.observe(dialog);
	signal?.addEventListener("abort", () => sized.disconnect(), { once: true });
	// The empty screen is the dialog itself; anything in the sheet is another target.
	dialog.addEventListener(
		"click",
		(event) => {
			if (event.target === dialog) close();
		},
		options,
	);
}

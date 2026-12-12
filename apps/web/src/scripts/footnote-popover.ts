// Footnote + honorific popovers: hover on desktop, tap-to-toggle on touch, Tab-focus
// on keyboard. Wired by ArticleBody for all three reading templates — essays, answers
// and fördjupningar carry GFM footnotes and honorific spans alike.

// The meaning is the glyph's own `data-tip` (rehype-honorific.ts, Honorific.astro), so the
// popover and the CSS tooltip say one thing. This map is the fallback for a glyph without
// one; it said »vare med honom« where the tooltip said »vare över honom« (2026-10-16).
const HONORIFIC_TITLES: Record<string, string> = {
	swt: "jalla jalaluhu – upphöjd är Hans majestät",
	saw: "sallallahu alayhi wa sallam – Guds frid och välsignelser vare över honom",
};

export function initFootnotePopovers(): void {
	// Once per page: a second call finds the popover and leaves. Two routes each wired
	// this until 2026-10, and a fördjupning reached from an essay got two popovers with
	// one id (found 2026-10-16).
	if (document.getElementById("fn-popover")) return;
	const ctrl = new AbortController();
	const popover = document.createElement("div");
	popover.className = "fn-popover";
	popover.id = "fn-popover";
	popover.setAttribute("role", "tooltip");
	document.body.appendChild(popover);
	let hideTimer: ReturnType<typeof setTimeout> | null = null;
	let describedRef: HTMLElement | null = null;
	const isTouch = window.matchMedia("(hover: none) and (pointer: coarse)").matches;

	function positionPopover(anchor: Element) {
		const rect = anchor.getBoundingClientRect();
		popover.classList.add("fn-popover--visible");
		const popW = popover.offsetWidth;
		const popH = popover.offsetHeight;
		const pad = 12;
		const gap = 8;
		let left = rect.left + window.scrollX + rect.width / 2 - popW / 2;
		// On mobile the previous note's offset can temporarily widen innerWidth.
		left = Math.max(pad, Math.min(left, document.documentElement.clientWidth - popW - pad));
		// Prefer above, then below; keep long notes inside the visible viewport.
		// CSS caps the height and lets the note itself scroll at enlarged text sizes.
		const above = rect.top - gap - popH;
		const preferredTop = above >= pad ? above : rect.bottom + gap;
		const top = Math.max(
			pad,
			Math.min(preferredTop, document.documentElement.clientHeight - popH - pad),
		);
		popover.style.top = `${top + window.scrollY}px`;
		popover.style.left = `${left}px`;
	}

	/** Is this note already rendered in the margin?
	 *
	 *  Above 65rem an essay floats every footnote into the gutter beside its marker,
	 *  and a popover would then be the same sentence a second time, under the reader's
	 *  cursor, covering the note it duplicates.
	 *
	 *  Asked of the DOM rather than of a matchMedia with the breakpoint copied in:
	 *  `offsetParent` is null exactly when the CSS branch has `display: none`, so this
	 *  tracks the media query without repeating its literal — the house rule is one
	 *  spelling per breakpoint — and re-evaluates on resize for free. Returns false on
	 *  svar and fördjupning, which emit no sidenotes at all, so their popovers are
	 *  untouched. The honorific path never reaches here and keeps working at every
	 *  width. */
	function sidenoteVisible(fnId: string): boolean {
		const id = fnId.replace(/^user-content-fn-/, "");
		const note = document.querySelector<HTMLElement>(`.sidenote[data-fn="${CSS.escape(id)}"]`);
		return note !== null && note.offsetParent !== null;
	}

	function showPopover(ref: HTMLAnchorElement) {
		const fnId = ref.getAttribute("href")?.replace("#", "");
		if (!fnId) return;
		if (sidenoteVisible(fnId)) return;
		const fnLi = document.getElementById(fnId);
		if (!fnLi) return;

		if (hideTimer) {
			clearTimeout(hideTimer);
			hideTimer = null;
		}

		const clone = fnLi.cloneNode(true) as HTMLElement;
		for (const backref of clone.querySelectorAll(".data-footnote-backref")) backref.remove();
		popover.innerHTML = clone.innerHTML;
		popover.setAttribute("data-fn-id", fnId);
		positionPopover(ref.closest("sup") ?? ref);
		// Announce the note content to screen readers while it is shown.
		describedRef?.removeAttribute("aria-describedby");
		ref.setAttribute("aria-describedby", popover.id);
		describedRef = ref;
	}

	function showHonorificPopover(el: HTMLElement) {
		const code = el.classList.contains("honorific--swt")
			? "swt"
			: el.classList.contains("honorific--saw")
				? "saw"
				: null;
		const title = el.dataset.tip ?? (code ? HONORIFIC_TITLES[code] : null);
		if (!title) return;
		if (hideTimer) {
			clearTimeout(hideTimer);
			hideTimer = null;
		}
		describedRef?.removeAttribute("aria-describedby");
		el.setAttribute("aria-describedby", popover.id);
		describedRef = el;
		popover.textContent = title;
		popover.setAttribute("data-fn-id", "honorific");
		positionPopover(el);
	}

	function dismissPopover() {
		popover.classList.remove("fn-popover--visible");
		popover.removeAttribute("data-fn-id");
		describedRef?.removeAttribute("aria-describedby");
		describedRef = null;
	}

	function scheduleDismiss() {
		hideTimer = setTimeout(dismissPopover, 200);
	}

	// Prevent footnote links from navigating — capture phase runs before Astro's router
	document.addEventListener(
		"click",
		(e) => {
			if ((e.target as HTMLElement).closest("a[data-footnote-ref]")) e.preventDefault();
		},
		{ capture: true, signal: ctrl.signal },
	);

	// Hover: show on mouseenter, hide on mouseleave (with grace period)
	document.addEventListener(
		"mouseenter",
		(e) => {
			if (isTouch) return;
			// closest?. — these are bound to document, so e.target is the document
			// itself when the pointer crosses the page boundary.
			const target = e.target as HTMLElement;
			const ref = target.closest?.<HTMLAnchorElement>("a[data-footnote-ref]");
			if (ref) {
				showPopover(ref);
				return;
			}
			const hon = target.closest?.<HTMLElement>(".honorific");
			if (hon) showHonorificPopover(hon);
		},
		{ capture: true, signal: ctrl.signal },
	);

	document.addEventListener(
		"mouseleave",
		(e) => {
			if (isTouch) return;
			const target = e.target as HTMLElement;
			if (target.closest?.("a[data-footnote-ref]") || target.closest?.(".honorific"))
				scheduleDismiss();
		},
		{ capture: true, signal: ctrl.signal },
	);

	// Keep popover visible while hovering over it
	popover.addEventListener("mouseenter", () => {
		if (hideTimer) {
			clearTimeout(hideTimer);
			hideTimer = null;
		}
	});
	popover.addEventListener("mouseleave", scheduleDismiss);

	// Keyboard: show on Tab-focus, dismiss when focus moves on. :focus-visible
	// keeps tap- and click-driven focus from double-triggering the touch toggle
	// and hover paths below.
	document.addEventListener(
		"focusin",
		(e) => {
			const ref = (e.target as HTMLElement).closest?.<HTMLAnchorElement>("a[data-footnote-ref]");
			if (ref?.matches(":focus-visible")) showPopover(ref);
		},
		{ signal: ctrl.signal },
	);
	document.addEventListener(
		"focusout",
		(e) => {
			if ((e.target as HTMLElement).closest?.("a[data-footnote-ref]")) scheduleDismiss();
		},
		{ signal: ctrl.signal },
	);

	// Click: prevent default jump; on touch and keyboard (detail === 0) toggle
	document.addEventListener(
		"click",
		(e) => {
			const target = e.target as HTMLElement;
			const ref = target.closest<HTMLAnchorElement>("a[data-footnote-ref]");
			if (ref) {
				e.preventDefault();
				if (isTouch || e.detail === 0) {
					const fnId = ref.getAttribute("href")?.replace("#", "");
					if (
						popover.getAttribute("data-fn-id") === fnId &&
						popover.classList.contains("fn-popover--visible")
					) {
						dismissPopover();
					} else {
						showPopover(ref);
					}
				}
				return;
			}
			const hon = target.closest<HTMLElement>(".honorific");
			if (hon && isTouch) {
				if (
					describedRef === hon &&
					popover.getAttribute("data-fn-id") === "honorific" &&
					popover.classList.contains("fn-popover--visible")
				) {
					dismissPopover();
				} else {
					showHonorificPopover(hon);
				}
				return;
			}
			if (!popover.contains(target)) {
				dismissPopover();
			}
		},
		{ signal: ctrl.signal },
	);

	document.addEventListener(
		"keydown",
		(e) => {
			if (e.key === "Escape" && popover.classList.contains("fn-popover--visible")) {
				e.stopPropagation();
				dismissPopover();
			}
		},
		{ capture: true, signal: ctrl.signal },
	);

	document.addEventListener(
		"astro:before-swap",
		() => {
			ctrl.abort();
			if (hideTimer) clearTimeout(hideTimer);
			dismissPopover();
			popover.remove();
		},
		{ once: true },
	);
}

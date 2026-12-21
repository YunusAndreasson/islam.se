import { LOCATING, locationFailed } from "../lib/geolocation";
import { nearest } from "../lib/geom";
import { filterFromUrl, matchesFilter, queryTerms, urlWithFilter } from "../lib/moskeer/filter";
import { onPage } from "./page";

// Own the list and URL for the lifetime of the page, even if WebGL fails.
onPage((signal) => {
	const page = document.querySelector<HTMLElement>(".moskeer");
	if (!page) return;
	const map = page.querySelector<HTMLElement>("#moskeer-map");
	const buttons = page.querySelectorAll<HTMLButtonElement>("[data-mk-view]");
	const setView = (view: string) => {
		page.dataset.view = view;
		for (const button of buttons)
			button.setAttribute("aria-pressed", String(button.dataset.mkView === view));
		document.dispatchEvent(new CustomEvent("mosques:view-changed"));
	};
	setView(location.hash && !document.getElementById(location.hash.slice(1)) ? "map" : "list");
	for (const button of buttons)
		button.addEventListener("click", () => setView(button.dataset.mkView ?? "list"), { signal });
	document.addEventListener("mosques:show-map", () => setView("map"), { signal });
	document.addEventListener("mosques:show-list", () => setView("list"), { signal });

	const search = page.querySelector<HTMLInputElement>("#mk-search");
	const county = page.querySelector<HTMLSelectElement>("#mk-lan");
	const rows = page.querySelectorAll<HTMLElement>(".mk-item");
	page.addEventListener(
		"click",
		(event) => {
			if (
				!map ||
				map.classList.contains("is-error") ||
				event.defaultPrevented ||
				event.metaKey ||
				event.ctrlKey ||
				event.shiftKey ||
				event.altKey
			)
				return;
			const row =
				event.target instanceof Element ? event.target.closest<HTMLElement>(".mk-item") : null;
			if (!row?.dataset.id) return;
			event.preventDefault();
			map.dataset.pendingId = row.dataset.id;
			setView("map");
			map.dispatchEvent(new Event("mosques:select"));
			map.scrollIntoView({ block: "nearest", behavior: "instant" });
		},
		{ signal },
	);
	const linked = filterFromUrl(
		location.search,
		county ? Array.from(county.options, (o) => o.value) : [],
	);
	if (search) search.value = linked.raw;
	if (county) county.value = linked.lan;
	const filter = () => {
		const query = search?.value.trim() ?? "";
		const terms = queryTerms(query);
		const selected = county?.value ?? "";
		let count = 0;
		for (const row of rows) {
			const visible = matchesFilter(row.dataset.search ?? "", row.dataset.lan, terms, selected);
			row.parentElement?.toggleAttribute("hidden", !visible);
			if (visible) count++;
		}
		syncGroups(page, Boolean(query || selected));
		const countLabel = page.querySelector("#mk-count");
		if (countLabel) countLabel.textContent = `${count} ${count === 1 ? "moské" : "moskéer"}`;
		const empty = page.querySelector<HTMLElement>("#mk-empty");
		if (empty) empty.hidden = count > 0;
		const reset = page.querySelector<HTMLButtonElement>("#mk-reset");
		if (reset) reset.hidden = !(query || selected);
		const next = urlWithFilter(location.href, query, selected);
		if (next !== location.href) history.replaceState(history.state, "", next);
		if (map) {
			delete map.dataset.pendingId;
			map.dispatchEvent(new Event("mosques:filter"));
		}
	};
	search?.addEventListener("input", filter, { signal });
	county?.addEventListener("change", filter, { signal });
	for (const reset of page.querySelectorAll("#mk-reset, #mk-clear"))
		reset.addEventListener(
			"click",
			() => {
				if (search) search.value = "";
				if (county) county.value = "";
				filter();
				search?.focus();
			},
			{ signal },
		);
	const geo = page.querySelector<HTMLButtonElement>("#mk-geo");
	const status = page.querySelector<HTMLElement>("#mk-geo-status");
	if (geo && status)
		geo.addEventListener(
			"click",
			() => {
				if (map?.dataset.interactive || geo.ariaBusy === "true") return;
				if (!navigator.geolocation) {
					status.textContent = locationFailed();
					return;
				}
				geo.ariaBusy = "true";
				status.textContent = LOCATING;
				navigator.geolocation.getCurrentPosition(
					({ coords }) => {
						if (signal.aborted) return;
						geo.ariaBusy = null;
						const row = nearest(
							[...rows],
							{ lat: coords.latitude, lon: coords.longitude },
							(item) => ({
								lat: Number(item.dataset.lat),
								lon: Number(item.dataset.lng),
							}),
						);
						if (!(row && map)) return;
						if (search) search.value = "";
						if (county) county.value = "";
						filter();
						const link = document.createElement("a");
						link.href = row.getAttribute("href") ?? "";
						link.textContent = row.querySelector(".mk-item-name")?.textContent ?? "";
						status.replaceChildren("Närmast dig: ", link);
						map.dataset.pendingId = row.dataset.id ?? "";
						setView("map");
						map.dispatchEvent(new Event("mosques:select"));
					},
					(error) => {
						if (signal.aborted) return;
						geo.ariaBusy = null;
						status.textContent = locationFailed(error.code);
					},
					{ timeout: 8000 },
				);
			},
			{ signal },
		);
	filter();
});

function syncGroups(page: HTMLElement, expanded: boolean) {
	for (const group of page.querySelectorAll<HTMLDetailsElement>(".mk-lan")) {
		const visible = group.querySelectorAll(".mk-lan-list > li:not([hidden])").length;
		group.hidden = visible === 0;
		group.open = expanded;
		const label = group.querySelector(".mk-lan-count");
		if (label) label.textContent = String(visible);
	}
}

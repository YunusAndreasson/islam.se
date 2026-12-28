// The builder's glue: controls → ScreenConfig → URL fragment → a link and a live preview.
//
// It holds no state of its own beyond the config. Every keystroke rebuilds the fragment
// and writes it onto the preview iframe, which is the real display page — so what the
// mosque is looking at while it configures is not a mock-up of the wall, it IS the wall.
//
// It also writes the value beside every collapsed disclosure. That is not decoration:
// a fold that hides its own state is how a mosque ends up praying by the wrong
// calculation method with nothing on the page admitting it.

import { PRAYER_LABELS } from "../lib/bonetider/prayer-times";
import {
	DEFAULT_SCREEN_CONFIG,
	decodeScreenConfig,
	encodeScreenConfig,
	IQAMA_KEYS,
	type IqamaKey,
	type IqamaRule,
	normalizeClockTime,
	type ScreenConfig,
	screenView,
} from "../lib/bonetider/screen-config";
import { screenSchedule } from "../lib/bonetider/screen-schedule";
import type { PrayerSettings } from "../lib/bonetider/settings";
import { madhabLabel, methodLabel } from "../lib/bonetider/settings-options";
import { readJsonScript } from "../lib/json-script";
import { readStored, removeStored, writeStored } from "../lib/web-storage";
import { BT_SETTINGS_CHANGE, setScreenSettings } from "./bonetider-settings-form";
import { copyText, flashText } from "./clipboard";
import { onPage } from "./page";

interface Entry {
	n: string;
	c: string;
	s: string;
	lat: number;
	lon: number;
}

const VISA = "/bonetider/skarm/visa/";

function fillDatalist(list: HTMLDataListElement, entries: Entry[]): Map<string, Entry> {
	const byLabel = new Map<string, Entry>();
	const frag = document.createDocumentFragment();
	for (const e of entries) {
		// The label carries the city because Sweden has several Kyrkbyn and more than one
		// Islamiska Kulturcentret, and a picker that offers the same word twice is a picker
		// that will be chosen wrongly.
		const label = e.c && e.c !== e.n ? `${e.n} – ${e.c}` : e.n;
		if (byLabel.has(label)) continue;
		byLabel.set(label, e);
		const opt = document.createElement("option");
		opt.value = label;
		frag.append(opt);
	}
	list.append(frag);
	return byLabel;
}

/** "15 · 15 · 15 · 5 · 15 min", or a mixed row once a prayer is pinned to a clock
 *  time — in which case the unit is dropped, because half the row is no longer minutes. */
function iqamaSummary(config: ScreenConfig): string {
	const rules = IQAMA_KEYS.map((k) => config.iqama[k]);
	if (rules.every((r) => !r.at && r.offset === 0)) return "Inga iqāma-tider";
	const parts = rules.map((r) => r.at ?? (r.offset ? String(r.offset) : "–"));
	return rules.some((r) => r.at) ? parts.join(" · ") : `${parts.join(" · ")} min`;
}

function fredagSummary(config: ScreenConfig): string {
	if (config.jumua && config.notice) return `Khutba ${config.jumua} och anslag`;
	if (config.jumua) return `Khutba ${config.jumua}`;
	if (config.notice) return "Anslag";
	return "Inget ifyllt";
}

function setText(id: string, text: string): void {
	const el = document.getElementById(id);
	if (el && el.textContent !== text) el.textContent = text;
}

function boot(signal: AbortSignal): (() => void) | undefined {
	const root = document.querySelector<HTMLElement>(".sk-split");
	const frameEl = document.querySelector<HTMLIFrameElement>("#sk-frame");
	if (!(root && frameEl)) return;
	// Re-bound after the guard: TypeScript does not carry the narrowing into the nested
	// closures below, and it is used throughout.
	const frame: HTMLIFrameElement = frameEl;

	const mosques = readJsonScript<Entry[]>(document.getElementById("sk-mosque-data"), []);
	const places = readJsonScript<Entry[]>(document.getElementById("sk-place-data"), []);
	const mosqueList = document.querySelector<HTMLDataListElement>("#sk-mosques");
	const ortList = document.querySelector<HTMLDataListElement>("#sk-orter");
	const byMosque = mosqueList ? fillDatalist(mosqueList, mosques) : new Map<string, Entry>();
	const byOrt = ortList ? fillDatalist(ortList, places) : new Map<string, Entry>();
	const ortBySlug = new Map(places.map((p) => [p.s, p]));

	const container = root;
	const get = <T extends HTMLElement = HTMLInputElement>(selector: string) => {
		const found = container.querySelector<T>(selector);
		if (!found) throw new Error(`Missing screen control ${selector}`);
		return found;
	};
	const mosque = get("#sk-mosque"),
		ort = get("#sk-ort"),
		name = get("#sk-name"),
		place = get("#sk-place");
	const jumua = get("#sk-jumua"),
		notice = get("#sk-notice"),
		quiet = get("#sk-quiet");
	const view = get<HTMLSelectElement>("#sk-view"),
		ratio = get<HTMLSelectElement>("#sk-ratio");
	const open = get<HTMLAnchorElement>("#sk-open"),
		copy = get<HTMLButtonElement>("#sk-copy");
	const form = get<HTMLFormElement>(".bt-settings");
	const draftKey = "bonetider:skarm:draft";
	const fields = IQAMA_KEYS.map((key) => ({
		key,
		mode: get<HTMLSelectElement>(`[data-mode="${key}"]`),
		input: get(`[data-iqama="${key}"]`),
	}));
	let settings: PrayerSettings = DEFAULT_SCREEN_CONFIG.settings;
	let timer: number | undefined;
	let previous = "";
	let imported: Entry | undefined;
	const label = (e: Entry) => (e.c && e.n !== e.c ? `${e.n} – ${e.c}` : e.n);
	function find(list: Map<string, Entry>, value: string) {
		const text = value.trim().toLocaleLowerCase("sv");
		if (!text) return;
		const direct = list.get(value.trim());
		if (direct) return direct;
		const matches = [...list].filter(
			([key, e]) => key.toLocaleLowerCase("sv") === text || e.n.toLocaleLowerCase("sv") === text,
		);
		return matches.length === 1 ? matches[0]?.[1] : undefined;
	}
	function configure(mode: string, input: HTMLInputElement) {
		input.disabled = mode === "off";
		input.inputMode = mode === "at" ? "text" : "numeric";
		input.placeholder = mode === "at" ? "21:00" : mode === "offset" ? "15" : "–";
	}
	function restoreTimes(c: ScreenConfig) {
		for (const { key, input, mode } of fields) {
			const rule = c.iqama[key];
			mode.value = rule.at ? "at" : rule.offset ? "offset" : "off";
			input.value = rule.at ?? (rule.offset ? String(rule.offset) : "");
			configure(mode.value, input);
		}
	}

	function restore(hash: string) {
		const { config: c, issues } = decodeScreenConfig(hash);
		if (issues.length || new URLSearchParams(hash).has("nu")) return false;
		const match = mosques.find((m) => m.lat === c.lat && m.lon === c.lon && m.s === c.ort);
		const city = ortBySlug.get(c.ort);
		mosque.value = hash && match ? label(match) : "";
		ort.value = hash && !match ? (city ? label(city) : c.ortName) : "";
		imported =
			hash && !match ? { n: c.ortName, c: "", s: c.ort, lat: c.lat, lon: c.lon } : undefined;
		name.value = c.name;
		place.value = c.place;
		jumua.value = c.jumua;
		notice.value = c.notice;
		quiet.value = String(c.quietMinutes);
		view.value = screenView(hash);
		settings = c.settings;
		setScreenSettings(form, settings);
		restoreTimes(c);
		if (ort.value) get<HTMLDetailsElement>(".sk-fold--manual").open = true;
		return true;
	}

	function preview(hash: string) {
		clearTimeout(timer);
		timer = window.setTimeout(() => {
			if (previous === hash) return;
			previous = hash;
			frame.contentWindow?.location.replace(`${VISA}#${hash}`);
		}, 350);
	}
	function readTimes(errors: string[]) {
		const iqama = {} as Record<IqamaKey, IqamaRule>;
		for (const { key, input, mode } of fields) {
			const raw = input.value.trim();
			const at = normalizeClockTime(raw);
			let error = "";
			if (mode.value === "off") iqama[key] = { offset: 0 };
			else if (at) iqama[key] = { at, offset: DEFAULT_SCREEN_CONFIG.iqama[key].offset };
			else if (
				mode.value === "offset" &&
				/^\d+$/.test(raw) &&
				Number(raw) >= 1 &&
				Number(raw) <= 180
			)
				iqama[key] = { offset: Number(raw) };
			else {
				error =
					PRAYER_LABELS[key] +
					" behöver " +
					(mode.value === "at" ? "ett klockslag, t.ex. 21:00." : "1–180 minuter.");
				errors.push(error);
				iqama[key] = { offset: 0 };
			}
			input.setCustomValidity(error);
		}
		return iqama;
	}
	function locationStatus(c: ScreenConfig, selected: Entry | undefined, picked: Entry | undefined) {
		const status = get<HTMLElement>("#sk-mosque-status");
		const typed = !!(ort.value || mosque.value);
		status.dataset.state = picked ? "" : typed ? "nomatch" : "empty";
		const statusText = picked
			? `Bönetider för ${c.ortName}.`
			: typed
				? "Välj en moské eller ort i listan."
				: "Välj moské eller ange ort. Exemplet visar Stockholm.";
		if (status.textContent !== statusText) status.textContent = statusText;
		mosque.setAttribute("aria-invalid", String(!!mosque.value && !selected));
		ort.setAttribute("aria-invalid", String(!!ort.value && !picked));
	}
	function writeResult(c: ScreenConfig, hash: string, ready: boolean, errors: string[]) {
		const url = `${window.location.origin}${VISA}#${hash}`;
		copy.disabled = !ready;
		open.setAttribute("aria-disabled", String(!ready));
		if (ready) open.setAttribute("href", `${VISA}#${hash}`);
		else open.removeAttribute("href");
		setText("sk-url", ready ? url : "");
		setText("sk-warning", errors.join(" "));
		setText(
			"sk-sum-iqama",
			fields.some(({ input }) => !input.validity.valid) ? "Kontrollera tiderna" : iqamaSummary(c),
		);
		setText("sk-sum-fredag", jumua.validity.valid ? fredagSummary(c) : "Kontrollera tiden");
		setText("sk-sum-calc", `${methodLabel(settings)} · ${madhabLabel(settings)}`);
		if (ready) {
			writeStored(draftKey, hash);
			setText(
				"sk-draft",
				readStored(draftKey) === hash
					? "Senaste giltiga utkastet sparas i den här webbläsaren."
					: "Utkastet kunde inte sparas. Kopiera länken.",
			);
		}
	}
	function readConfig(picked: Entry | undefined, errors: string[]): ScreenConfig {
		const city = picked ? (ortBySlug.get(picked.s) ?? picked) : undefined;
		const iqama = readTimes(errors);
		const friday = normalizeClockTime(jumua.value);
		jumua.setCustomValidity(jumua.value.trim() && !friday ? "Ange khutba som 13:00." : "");
		if (!jumua.validity.valid) errors.push(jumua.validationMessage);
		if (!quiet.validity.valid) errors.push("Ange en bönelängd på 0–60 hela minuter.");
		if (form.querySelector(":invalid")) errors.push("Kontrollera beräkningen.");
		return {
			...DEFAULT_SCREEN_CONFIG,
			ort: city?.s ?? DEFAULT_SCREEN_CONFIG.ort,
			ortName: city?.n ?? DEFAULT_SCREEN_CONFIG.ortName,
			lat: picked?.lat ?? DEFAULT_SCREEN_CONFIG.lat,
			lon: picked?.lon ?? DEFAULT_SCREEN_CONFIG.lon,
			name: name.value.trim(),
			place: place.value.trim(),
			iqama,
			jumua: friday,
			notice: notice.value.trim(),
			quietMinutes: Number(quiet.value),
			settings,
		};
	}
	function sync() {
		const selected = find(byMosque, mosque.value);
		const picked = selected ?? imported ?? find(byOrt, ort.value);
		const errors: string[] = [];
		const c = readConfig(picked, errors);
		locationStatus(c, selected, picked);
		const viewParam = view.value === "karta" ? "" : `&vy=${view.value}`;
		const hash = encodeScreenConfig(c) + viewParam;
		if (picked && !errors.length) {
			const conflicts = screenSchedule(c, new Date()).events.filter(
				(e) => e.day === 0 && e.conflict,
			);
			for (const e of conflicts)
				errors.push(
					PRAYER_LABELS[e.key] +
						" har en iqāma utanför dagens bönetid. Ändra tiden eller välj Ingen iqāma.",
				);
		}
		const ready = !!picked && !errors.length;
		writeResult(c, hash, ready, errors);
		if (errors.length) clearTimeout(timer);
		else preview(picked ? hash : encodeScreenConfig(DEFAULT_SCREEN_CONFIG) + viewParam);
	}
	mosque.addEventListener("input", () => {
		imported = undefined;
		ort.value = "";
		const m = find(byMosque, mosque.value);
		name.value = m?.n ?? "";
		place.value = m?.c ?? "";
	});
	ort.addEventListener("input", () => {
		imported = undefined;
		if (mosque.value) {
			mosque.value = "";
			name.value = "";
			place.value = "";
		}
	});
	for (const { key, mode, input } of fields) {
		mode.addEventListener("change", () => {
			configure(mode.value, input);
			input.value = mode.value === "offset" ? String(DEFAULT_SCREEN_CONFIG.iqama[key].offset) : "";
		});
		input.addEventListener("change", () => {
			const at = normalizeClockTime(input.value);
			if (at) {
				mode.value = "at";
				configure("at", input);
				input.value = at;
			}
		});
	}
	jumua.addEventListener("change", () => {
		jumua.value = normalizeClockTime(jumua.value) || jumua.value;
	});
	container.addEventListener("input", sync);
	container.addEventListener("change", sync);
	form.addEventListener(BT_SETTINGS_CHANGE, (e) => {
		settings = (e as CustomEvent<{ settings: PrayerSettings }>).detail.settings;
		sync();
	});
	copy.addEventListener("click", async () => {
		flashText(copy, (await copyText(open.href)) ? "Kopierad" : "Markera länken nedan");
	});
	const source = get("#sk-import");
	get("#sk-load").addEventListener("click", () => {
		let ok = false;
		try {
			const url = new URL(source.value.trim());
			const hash = url.hash.slice(1);
			ok = url.pathname === VISA && !!new URLSearchParams(hash).get("ort") && restore(hash);
		} catch {
			/* Not a URL. */
		}
		setText(
			"sk-import-status",
			ok ? "Länken är inläst." : "Ange en fullständig, giltig skärmlänk.",
		);
		if (ok) sync();
	});
	get("#sk-reset").addEventListener("click", () => {
		removeStored(draftKey);
		source.value = "";
		restore("");
		sync();
		setText("sk-import-status", "Utkastet har rensats.");
		setText("sk-draft", "");
	});
	const wall = get<HTMLElement>(".sk-wall"),
		box = get<HTMLElement>(".sk-preview");
	const sizePreview = () => box.style.setProperty("--ratio", ratio.value);
	ratio.addEventListener("change", sizePreview);
	window.addEventListener("pageshow", sizePreview, { signal });
	sizePreview();
	const expand = get<HTMLButtonElement>("#sk-expand");
	expand.hidden = !document.fullscreenEnabled;
	expand.addEventListener("click", async () => {
		try {
			if (document.fullscreenElement) await document.exitFullscreen();
			else await wall.requestFullscreen();
		} catch {
			setText("sk-warning", "Webbläsaren nekade helskärm.");
		}
	});
	document.addEventListener(
		"fullscreenchange",
		() => {
			expand.textContent = document.fullscreenElement ? "Förminska" : "Förstora";
		},
		{ signal },
	);
	function checkFit() {
		const doc = frame.contentDocument;
		const clipped = [".ms-mosque", ".ms-place", ".ms-notice"].some((sel) => {
			const el = doc?.querySelector<HTMLElement>(sel);
			if (!el?.textContent) return false;
			// Measure actual line boxes. Font ascenders can extend scrollHeight
			// even on a single unclipped line.
			const height = el.clientHeight;
			el.style.display = "block";
			const expanded = el.clientHeight;
			el.style.removeProperty("display");
			return expanded > height + 1;
		});
		setText("sk-fit", clipped ? "Texten ryms inte. Korta namn, plats eller anslag." : "");
	}
	frame.addEventListener("load", () => {
		checkFit();
		frame.contentDocument?.fonts.ready.then(checkFit);
	});
	const observer = typeof ResizeObserver === "function" ? new ResizeObserver(checkFit) : null;
	observer?.observe(frame);
	if (!restore(readStored(draftKey) ?? "")) restore("");
	sync();
	return () => {
		clearTimeout(timer);
		observer?.disconnect();
	};
}
onPage(boot);

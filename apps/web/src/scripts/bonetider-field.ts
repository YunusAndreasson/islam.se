// Client glue for every <PrayerField> on a page: wires the canvas renderer, keeps the
// readout (next prayer + live countdown + today's times) ticking, and re-renders when the
// user changes settings or location. Imported once; mounts all .bonetider-field nodes.
import { navigate } from "astro:transitions/client";
import {
	computePrayerTimes,
	countdownLabel,
	formatTime,
	nextPrayer,
	nextTimeLead,
	PRAYER_LABELS,
	PRAYER_ORDER,
	PRAYER_SWEDISH_NAMES,
	type PrayerKey,
	stockholmDateLabel,
	stockholmDayKey,
	stockholmIsoDate,
} from "../lib/bonetider/prayer-times";
// Type-only: the renderer itself is imported dynamically in mountOne. It drags in the Sweden
// and neighbour outlines plus the marching-squares contour build, and this module is mounted by
// the mast on EVERY page — a static import shipped ~32 kB gzip of map to essays and svar pages.
import type {
	createFieldRenderer,
	FieldLocation,
	MapDetail,
	Scheme,
} from "../lib/bonetider/render-field";
import type { PrayerSettings } from "../lib/bonetider/settings";
import { solarParams, sunPositionAt } from "../lib/bonetider/solar/sun";
import {
	CHANGE_EVENT,
	loadLocation,
	loadSettings,
	MINUTE_EVENT,
	saveLocation,
} from "../lib/bonetider/storage";
import { LOCATING, locationFailed } from "../lib/geolocation";
import { nearest } from "../lib/geom";
import { hijriAtLabel, learnHijri } from "../lib/markesdagar";
import { whenIdle } from "./idle";
import { onPage } from "./page";
import { paintHorizon } from "./prayer-horizon";
import { currentScheme, watchScheme } from "./scheme";

interface PrayerState {
	/** `day|settings|lat,lon` — the inputs the day's times depend on. */
	key: string;
	today: ReturnType<typeof computePrayerTimes>;
	nextKey: PrayerKey;
	target: number;
}

interface Instance {
	el: HTMLElement;
	fixed: boolean;
	base: FieldLocation;
	/** Whether the field is on (or near) screen. The canvas and the front page's horizon are
	 *  drawn only while it is: the one is pure GPU/CPU waste on a long page, and the other
	 *  measures its labels, which forces the layout of a movement content-visibility had
	 *  left alone. A plain readout has nothing to skip and is always »visible«. */
	visible: boolean;
	canvas: HTMLCanvasElement | null;
	/** The front page's prayer-day line (prayer-horizon.ts). */
	horizon: boolean;
	/** What `visObserver` watches, if anything. */
	observed?: Element;
	startRenderer?: () => void;
	/** Present for map fields; absent for the canvas-less top strip. */
	render?: (
		cfg: Parameters<ReturnType<typeof createFieldRenderer>["render"]>[0],
		now: Date,
	) => void;
	readout: {
		nextName: HTMLElement | null;
		/** Optional Swedish gloss under/after the Arabic name (field overlay has it; strip omits it). */
		nextSub: HTMLElement | null;
		/** Optional clock time of the next prayer (the mast chip shows this instead of a countdown). */
		nextTime: HTMLElement | null;
		countdown: HTMLElement | null;
		place: HTMLElement | null;
		/** Hub only: the displayed date, updated independently of the place name. */
		captionDate: HTMLElement | null;
		/** Strip only: the sun/moon icon container, toggled day vs night over the place. */
		dayIcon: HTMLElement | null;
		times: Map<PrayerKey, HTMLElement>;
		rows: Map<PrayerKey, HTMLElement>;
	};
	resizeObserver?: ResizeObserver;
	/** Cached prayer-time state, recomputed only when the day, settings, location, or the
	 *  current next-prayer target changes — NOT every second. The per-second tick reads
	 *  `target` from here and only re-renders the countdown string. */
	state?: PrayerState;
	/** The next-prayer key currently reflected in the DOM (highlight + name), so a
	 *  roll-over between per-minute repaints can refresh those without a full readout rewrite. */
	renderedNextKey?: PrayerKey;
}

const instances: Instance[] = [];

// Settings and the stored location change rarely (only via the settings panel / location
// picker, which fire CHANGE_EVENT) but were being re-read from localStorage and JSON.parsed on
// every per-second tick, per field. Cache them in memory and invalidate on change, so the hot
// path touches neither localStorage nor the parser.
let cachedSettings: PrayerSettings | null = null;
let cachedSettingsKey = "";
function currentSettings(): PrayerSettings {
	if (!cachedSettings) {
		cachedSettings = loadSettings();
		cachedSettingsKey = JSON.stringify(cachedSettings);
	}
	return cachedSettings;
}

let storedLocationLoaded = false;
let cachedStoredLocation: ReturnType<typeof loadLocation> = null;
function currentStoredLocation(): ReturnType<typeof loadLocation> {
	if (!storedLocationLoaded) {
		cachedStoredLocation = loadLocation();
		storedLocationLoaded = true;
	}
	return cachedStoredLocation;
}

function invalidateStorageCache(): void {
	cachedSettings = null;
	storedLocationLoaded = false;
}

// Skip the drawing for off-screen fields. rootMargin pre-renders just before
// a field scrolls in, so there's no pop-in.
const visObserver = new IntersectionObserver(
	(entries) => {
		for (const e of entries) {
			const inst = instances.find((i) => i.observed === e.target);
			if (!inst) continue;
			const wasVisible = inst.visible;
			inst.visible = e.isIntersecting;
			// Becoming visible: render now rather than waiting for the next minute tick.
			if (inst.visible && !wasVisible) {
				if (inst.startRenderer) inst.startRenderer();
				else paint(inst, new Date());
			}
		}
	},
	{ rootMargin: "200px" },
);

function resolveLocation(inst: Instance): FieldLocation {
	if (inst.fixed) return inst.base;
	const stored = currentStoredLocation();
	return stored
		? { name: stored.name, latitude: stored.latitude, longitude: stored.longitude }
		: inst.base;
}

function mountOne(el: HTMLElement): void {
	if (el.dataset.bfMounted) return;
	el.dataset.bfMounted = "1";

	const base: FieldLocation = {
		name: el.dataset.name ?? "Stockholm",
		latitude: Number(el.dataset.lat ?? "59.3293"),
		longitude: Number(el.dataset.lon ?? "18.0686"),
	};
	const variant = el.dataset.variant === "full" ? "full" : "home";
	const fixed = el.dataset.fixed === "1";

	const times = new Map<PrayerKey, HTMLElement>();
	const rows = new Map<PrayerKey, HTMLElement>();
	for (const key of PRAYER_ORDER) {
		const row = el.querySelector<HTMLElement>(`[data-prayer="${key}"]`);
		if (row) {
			rows.set(key, row);
			const t = row.querySelector<HTMLElement>(".bf-t-time");
			if (t) times.set(key, t);
		}
	}

	// The top strip has no canvas — it's a readout only. Map fields get a renderer.
	const canvas = el.querySelector<HTMLCanvasElement>("canvas.bf-canvas");

	const inst: Instance = {
		el,
		fixed,
		base,
		visible: true,
		canvas,
		horizon: el.classList.contains("bonetider-horizon"),
		readout: {
			nextName: el.querySelector(".bf-next-name"),
			nextSub: el.querySelector(".bf-next-sub"),
			nextTime: el.querySelector(".bf-next-time"),
			countdown: el.querySelector(".bf-countdown"),
			place: el.querySelector(".bf-place"),
			captionDate: el.querySelector(".bf-caption-date"),
			dayIcon: el.querySelector(".bs-icon"),
			times,
			rows,
		},
	};
	instances.push(inst);
	// Only canvas fields are worth observing; the strip/readout have no render to skip.
	if (canvas) {
		// A collapsed city map has no layout box. Observe the canvas itself so
		// reading the timetable alone never requests either map chunk.
		inst.visible = false;
		inst.observed = canvas;
		inst.startRenderer = () => {
			delete inst.startRenderer;
			whenIdle(() => void loadRenderer(inst, canvas, variant));
		};
		visObserver.observe(canvas);
		const toggle = el.querySelector<HTMLButtonElement>(".bf-map-toggle");
		if (toggle) {
			toggle.hidden = false;
			toggle.addEventListener("click", () => {
				const open = toggle.getAttribute("aria-expanded") !== "true";
				toggle.setAttribute("aria-expanded", String(open));
				toggle.textContent = open ? "Dölj solkartan" : "Visa solkartan";
			});
		}
	}
	// The front page's horizon fits its labels to the line as drawn, so a resize (a phone
	// turned, a window dragged) re-runs the fit instead of waiting for the minute tick.
	if (inst.horizon) {
		inst.visible = false;
		inst.observed = el;
		visObserver.observe(el);
		let drawn = 0;
		inst.resizeObserver = new ResizeObserver(([entry]) => {
			const width = entry?.contentRect.width ?? 0;
			if (width === drawn) return;
			// The first report is the line's own first layout, which the visibility
			// observer answers.
			const resized = drawn !== 0;
			drawn = width;
			if (resized && inst.visible && el.isConnected) paint(inst, new Date());
		});
		inst.resizeObserver.observe(el);
	}
}

/** The page map's detail (lib/bonetider/map-detail-page.ts): the wall's Natural Earth lakes,
 *  rivers and place names at the page's scale. One load shared by every field on the page;
 *  until it arrives, and if it never does, the map is the coarse outline it always was. */
let pageDetail: MapDetail | undefined;
let pageDetailLoad: Promise<boolean> | null = null;
function loadPageDetail(): Promise<boolean> {
	pageDetailLoad ??= import("../lib/bonetider/map-detail-page")
		.then((d) => {
			pageDetail = {
				sweden: d.SWEDEN_DETAIL,
				neighbors: d.NEIGHBORS_DETAIL,
				islands: d.ISLANDS_DETAIL,
				lakes: d.LAKES_DETAIL,
				rivers: d.RIVERS_DETAIL,
				towns: d.TOWNS_DETAIL,
				borders: d.BORDERS_DETAIL,
				countries: d.COUNTRIES_DETAIL,
				seas: d.SEAS_DETAIL,
				cities: d.CITIES_DETAIL,
				parks: d.PARKS_DETAIL,
				relief: undefined,
			};
			return true;
		})
		.catch(() => false);
	return pageDetailLoad;
}

/** Fetch the renderer alongside the readout paint, so it is normally in place before the
 *  field scrolls into view. Until it resolves `inst.render` is undefined and paint() just
 *  skips the canvas, exactly as it already does for an off-screen field. Never rejects. */
async function loadRenderer(
	inst: Instance,
	canvas: HTMLCanvasElement,
	variant: "home" | "full",
): Promise<void> {
	try {
		const { createFieldRenderer } = await import("../lib/bonetider/render-field");
		if (!inst.el.isConnected) return;
		const r = createFieldRenderer(canvas);
		inst.render = (cfg, now) =>
			r.render({ ...cfg, variant, ...(pageDetail ? { detail: pageDetail } : {}) }, now);
		// The first delivery paints an already-visible field. Later deliveries keep
		// the canvas bitmap in step with its CSS size so resizing cannot stretch it.
		inst.resizeObserver = new ResizeObserver(() => {
			if (inst.el.isConnected && inst.visible) paint(inst, new Date());
		});
		inst.resizeObserver.observe(canvas);
		// The lakes, rivers and names come after the first paint: the coarse outline is
		// already a whole map, and the detail is a 64 kB chunk every city page shares.
		requestAnimationFrame(() =>
			whenIdle(() => {
				if (!inst.el.isConnected) return;
				void loadPageDetail().then((loaded) => {
					if (loaded && inst.el.isConnected && inst.visible) paint(inst, new Date());
				});
			}),
		);
	} catch {
		// Chunk never arrived: the times, countdown and place stay live, and .bf-stage keeps
		// the flat SEA colour it is painted with pre-JS, so the block reads as intended.
	}
}

/** Is the sun above the horizon over a place right now? Drives the strip's sun/moon icon. */
function isDaylight(loc: FieldLocation, now: Date): boolean {
	const { declRad, eotMin } = solarParams(now);
	const utcMin = now.getUTCHours() * 60 + now.getUTCMinutes() + now.getUTCSeconds() / 60;
	return sunPositionAt(loc.latitude, loc.longitude, utcMin, declRad, eotMin).altDeg >= 0;
}

/** The front page's dateline under the wordmark (Header.astro): the civil day, and the
 *  islamic date that is running now, which turns at the reader's maghrib. */
function paintDateline(now: Date, maghrib: Date): void {
	const line = document.querySelector(".mast-dateline");
	if (!line) return;
	const day = line.querySelector(".mast-dateline-dag");
	if (day) {
		day.setAttribute("datetime", stockholmIsoDate(now));
		day.textContent = stockholmDateLabel(now, "full");
	}
	const hijri = line.querySelector(".mast-dateline-hijri");
	if (hijri) hijri.textContent = hijriAtLabel(now, maghrib);
}

function paint(inst: Instance, now: Date): void {
	const settings = currentSettings();
	const location = resolveLocation(inst);
	const scheme = currentScheme();
	const st = ensureState(inst, now, location, settings);
	// Skip the (expensive) canvas render when the field is scrolled off-screen; the
	// cheap readout below still updates so times are fresh the moment it scrolls in.
	if (inst.visible) inst.render?.({ location, settings, scheme, variant: "home" }, now);
	if (inst.readout.dayIcon) inst.readout.dayIcon.dataset.day = String(isDaylight(location, now));
	if (inst.horizon && inst.visible) {
		// Only a prayer still due TODAY is marked on the line; after Isha the target is
		// tomorrow's Fajr, which the horizon does not draw.
		const nextToday = st.target === st.today[st.nextKey].getTime() ? st.nextKey : null;
		paintHorizon(inst.el, now, st.today, nextToday, isDaylight(location, now));
	}
	writeReadout(inst, now, st, location);
}

/** The days worked out so far, by PrayerState.key. Shared by every field that asks for one. */
const states = new Map<string, PrayerState>();

// The day's prayer times depend only on (day, settings, location); the next-prayer target only
// advances when a prayer passes. Compute both lazily and cache on the instance, so the
// per-second tick reuses them instead of re-running adhan's solar maths every second. Recomputes
// today's times on a day/settings/location change, and rolls the target forward (cheaply)
// whenever the current one has passed.
function ensureState(
	inst: Instance,
	now: Date,
	location: FieldLocation,
	settings: PrayerSettings,
): PrayerState {
	// ⚠️ The STOCKHOLM day, not the visitor's — see stockholmDayKey for what the local-day
	// version cost. resolveNext's "all of today has passed" branch made it worse: fed a
	// stale day it rolled a FURTHER day forward, so a reader abroad was told the next
	// prayer was Fajr "om 24 tim" under a caption that correctly named the new Swedish day.
	const key = `${stockholmDayKey(now)}|${cachedSettingsKey}|${location.latitude},${location.longitude}`;
	let st = inst.state;
	if (!st || st.key !== key) {
		// The mast on the page before this one asked the same question, and so did the field
		// beside it: the day is worked out once per place.
		st = states.get(key);
		if (!st) {
			const today = computePrayerTimes(location, now, settings);
			st = { key, today, ...resolveNext(today, now, location, settings) };
			if (states.size >= 8) states.clear();
			states.set(key, st);
		}
		inst.state = st;
	}
	if (now.getTime() >= st.target) {
		Object.assign(st, resolveNext(st.today, now, location, settings));
	}
	return st;
}

// The next prayer to count down to, rolling to tomorrow's Fajr once the day's are all past
// (nextPrayer, which takes tomorrow as the next Stockholm day). Tomorrow's Fajr is computed
// only at that roll-over (then cached as the target), not per tick.
function resolveNext(
	today: ReturnType<typeof computePrayerTimes>,
	now: Date,
	location: FieldLocation,
	settings: PrayerSettings,
): { nextKey: PrayerKey; target: number } {
	const next = nextPrayer(location, today, now, settings);
	return { nextKey: next.key, target: next.at.getTime() };
}

// Full readout rewrite (per-minute / on change): today's six times, the next-prayer name and
// highlight, the countdown and the place. The per-second path (updateCountdownOnly) rewrites
// only the countdown string.
function writeReadout(inst: Instance, now: Date, st: PrayerState, location: FieldLocation): void {
	for (const key of PRAYER_ORDER) {
		inst.readout.times
			.get(key)
			?.replaceChildren(document.createTextNode(formatTime(st.today[key])));
	}
	for (const [key, row] of inst.readout.rows) {
		row.classList.toggle(
			"is-next-today",
			key === st.nextKey && st.target === st.today[key].getTime(),
		);
	}
	// »i morgon«, where a sentence names the next prayer and it is tomorrow's Fajr: the
	// front page's six cells then mark none of today's, and the sentence says why.
	const day = inst.el.querySelector<HTMLElement>(".bf-next-day");
	if (day) day.hidden = st.target === st.today[st.nextKey].getTime();
	if (inst.readout.nextName) inst.readout.nextName.textContent = PRAYER_LABELS[st.nextKey];
	if (inst.readout.nextSub) inst.readout.nextSub.textContent = PRAYER_SWEDISH_NAMES[st.nextKey];
	if (inst.readout.nextTime) inst.readout.nextTime.textContent = formatTime(new Date(st.target));
	if (inst.readout.countdown) {
		inst.readout.countdown.textContent = Number.isFinite(st.target)
			? countdownLabel(st.target - now.getTime())
			: "—";
	}
	if (inst.readout.place) inst.readout.place.textContent = location.name;
	const lead = nextTimeLead(st.nextKey, st.target, st.today);
	const label = inst.el.querySelector(".bf-next-lead");
	if (label) label.textContent = lead;
	if (inst.el.matches(".mast-prayer")) {
		inst.el.setAttribute(
			"aria-label",
			`${lead}: ${PRAYER_LABELS[st.nextKey]} ${formatTime(new Date(st.target))} ${location.name} – visa bönetider`,
		);
		paintDateline(now, st.today.maghrib);
	}
	inst.el
		.querySelector(".bf-times")
		?.setAttribute("aria-label", `Bönetider för ${location.name} i dag`);
	if (inst.readout.captionDate) {
		inst.readout.captionDate.setAttribute("datetime", stockholmIsoDate(now));
		inst.readout.captionDate.textContent = stockholmDateLabel(now);
	}
	inst.renderedNextKey = st.nextKey;
	const weather = inst.el.querySelector<HTMLElement>("[data-prayer-weather]");
	if (weather) void updateWeather(weather, st, location);
}

async function updateWeather(panel: HTMLElement, st: PrayerState, location: FieldLocation) {
	// Sunrise is shown in the timetable but isn't a prayer.
	const key = st.nextKey === "sunrise" ? "dhuhr" : st.nextKey;
	const time = st.nextKey === "sunrise" ? st.today.dhuhr.getTime() : st.target;
	const target = [location.latitude, location.longitude, time].join("/");
	if (panel.dataset.target !== target) {
		panel.hidden = true;
		panel.dataset.target = target;
	}
	if (
		!Number.isFinite(time) ||
		location.latitude < 55 ||
		location.latitude > 70 ||
		location.longitude < 10 ||
		location.longitude > 25 ||
		document.hidden
	)
		return;

	const forecast = await import("../lib/bonetider/weather")
		.then(({ prayerWeather }) => prayerWeather(location, time))
		.catch(() => undefined);
	if (!panel.isConnected || panel.dataset.target !== target) return;
	const heading = panel.querySelector("strong");
	const result = panel.querySelector("p");
	if (!(forecast && heading && result)) {
		panel.hidden = true;
		return;
	}
	const day = time === st.today[key].getTime() ? "" : " i morgon";
	heading.textContent = `${PRAYER_LABELS[key]}${day} · ${formatTime(new Date(time))}`;
	result.textContent = forecast.replace(/ (?=°C|%)/g, "\u00a0");
	panel.hidden = false;
}

/** Hide every "use my location" button when the browser has no Geolocation API
 *  (older browsers, insecure context) — a control that can't do anything reads as
 *  broken. Runs on every page-load, so view-transition pages are covered too. */
function hideUnsupportedGeo(): void {
	if ("geolocation" in navigator) return;
	for (const btn of document.querySelectorAll<HTMLElement>(".bf-geo")) btn.hidden = true;
}

function wireGeolocation(): void {
	document.addEventListener("click", (e) => {
		const btn = (e.target as HTMLElement)?.closest<HTMLButtonElement>(".bf-geo");
		// Ignore re-clicks while a lookup is in flight (the button is dimmed via aria-busy).
		if (!(btn && navigator.geolocation) || btn.getAttribute("aria-busy") === "true") return;
		const label = btn.textContent ?? "";
		const statusId = btn.getAttribute("aria-describedby");
		const status = statusId ? document.getElementById(statusId) : null;
		if (status) status.textContent = LOCATING;
		btn.setAttribute("aria-busy", "true");
		// Prefer persistent status feedback; older buttons fall back to a temporary label.
		const finish = (message?: string): void => {
			btn.removeAttribute("aria-busy");
			if (status) status.textContent = message ?? "";
			else if (message) {
				btn.textContent = message;
				window.setTimeout(() => {
					btn.textContent = label;
				}, 3000);
			}
		};
		navigator.geolocation.getCurrentPosition(
			async (pos) => {
				try {
					// Load the 2 128-place dataset only on demand — it's far too big to ship in
					// the initial bundle just to name a GPS fix.
					const { INDEXED_PLACES } = await import("../lib/bonetider/places-index");
					const here = { lat: pos.coords.latitude, lon: pos.coords.longitude };
					const best = nearest(INDEXED_PLACES, here, (p) => p);
					if (!best) return finish("Platsregistret är tomt");
					saveLocation({
						name: best.name,
						latitude: pos.coords.latitude,
						longitude: pos.coords.longitude,
					});
					// A city page pins its own town (fixed={true}), so a stored location changes
					// nothing on screen — the reader would press the button and watch Rinkeby's
					// times stay Rinkeby's. Take them to the town they are standing in instead.
					if (btn.dataset.nav === "1") {
						finish(status ? `Öppnar ${best.name} …` : undefined);
						// Through the router, as every other way into a page is: a full load
						// stopped the narration the floating player keeps across pages.
						// navigate() falls back to one where the page has no router.
						navigate(`/bonetider/${best.slug}/`);
						return;
					}
					finish(status ? `Visar tider för ${best.name}.` : undefined);
				} catch {
					finish("Kunde inte läsa in orterna. Försök igen.");
				}
			},
			(error) => finish(status ? locationFailed(error.code) : "Hittade inte platsen"),
			{ enableHighAccuracy: false, timeout: 8000, maximumAge: 600000 },
		);
	});
}

/** Lets go of the fields of a page that has been swapped out. */
function prune(): void {
	for (let i = instances.length - 1; i >= 0; i--) {
		const inst = instances[i];
		if (!inst || inst.el.isConnected) continue;
		if (inst.observed) visObserver.unobserve(inst.observed);
		inst.resizeObserver?.disconnect();
		instances.splice(i, 1);
	}
}

let lastMinute = -1;
let clockTimer: number | undefined;

/** Only a mounted countdown needs per-second resolution — the mast chip shows a clock time. */
function needsSeconds(): boolean {
	for (const inst of instances) if (inst.readout.countdown) return true;
	return false;
}

// Self-rescheduling rather than a fixed 1 Hz interval: this module is imported by the mast, so
// the old setInterval woke every page on the site 60 times a minute to do nothing. Without a
// countdown we sleep to the next minute boundary, and a hidden tab does not tick at all.
function scheduleTick(): void {
	if (clockTimer !== undefined) clearTimeout(clockTimer);
	clockTimer = undefined;
	if (document.hidden) return;
	const delay = needsSeconds() ? 1000 : 60_000 - (Date.now() % 60_000);
	clockTimer = window.setTimeout(runTick, delay);
}

function runTick(): void {
	const now = new Date();
	const minute = now.getHours() * 60 + now.getMinutes();
	const repaint = minute !== lastMinute; // canvas + times only need per-minute refresh
	lastMinute = minute;
	// The reschedule is in a `finally` because it is the clock's only heartbeat: this
	// module is imported by the mast, so a single throw inside paint() — a font metric
	// on a browser we have not seen, a canvas context lost to a GPU reset — would
	// otherwise stop the next-prayer chip on EVERY page until the reader navigated,
	// and a stopped clock showing a plausible time is indistinguishable from a
	// working one. The throw still reaches window.onerror; only the silence is fixed.
	// `lastMinute` is already consumed above, so a throwing paint is not retried 60
	// times a minute — it is retried once, at the next minute boundary.
	try {
		prune();
		for (const inst of instances) {
			if (repaint) paint(inst, now);
			else updateCountdownOnly(inst, now); // cheap per-second countdown (cached state)
		}
	} finally {
		if (repaint) window.dispatchEvent(new Event(MINUTE_EVENT));
		scheduleTick();
	}
}

function startClock(): void {
	runTick();
	document.addEventListener("visibilitychange", () => {
		// Coming back can be minutes later, so repaint at once instead of waiting out a delay.
		if (document.hidden) scheduleTick();
		else {
			lastMinute = -1;
			runTick();
		}
	});
}

// Per-second path: reuse the cached prayer state (no adhan recompute) and rewrite only the
// countdown string. ensureState rolls the target forward cheaply when a prayer passes; on that
// roll the next-prayer name/highlight is refreshed too, so the page stays correct between the
// per-minute repaints.
function updateCountdownOnly(inst: Instance, now: Date): void {
	if (!inst.readout.countdown) return;
	const settings = currentSettings();
	const location = resolveLocation(inst);
	const st = ensureState(inst, now, location, settings);
	if (inst.renderedNextKey !== st.nextKey) {
		writeReadout(inst, now, st, location);
		return;
	}
	inst.readout.countdown.textContent = Number.isFinite(st.target)
		? countdownLabel(st.target - now.getTime())
		: "—";
}

function repaintAll(): void {
	// A settings or location change fired CHANGE_EVENT — drop the cached settings/location so
	// the repaint (and the new instance state keys) pick up the new values.
	invalidateStorageCache();
	const now = new Date();
	for (const inst of instances) paint(inst, now);
}

// The canvas reads its palette from currentScheme() at paint time, so a theme change is
// only visible once something repaints — and the tick only repaints on a MINUTE boundary.
// watchScheme() (scheme.ts) is what makes the switch's choice show at once.
let paintedScheme: Scheme | null = null;
function onThemeChange(): void {
	const next = currentScheme();
	if (next === paintedScheme) return; // an astro:after-swap re-stamp of the same choice
	paintedScheme = next;
	const now = new Date();
	for (const inst of instances) paint(inst, now);
}

function mountAll(): void {
	for (const el of document.querySelectorAll<HTMLElement>(
		".bonetider-field, .bonetider-strip, .bonetider-mast, .bonetider-horizon",
	))
		mountOne(el);
}

let booted = false;
/** Mounts the page's fields and paints each of them once. */
function boot(): void {
	learnHijri(document.querySelector<HTMLElement>("[data-hijri]")?.dataset.hijri);
	mountAll();
	hideUnsupportedGeo();
	if (booted) {
		prune();
		repaintAll();
		// A navigation can add or remove a countdown, so re-pick the cadence now.
		scheduleTick();
		return;
	}
	booted = true;
	paintedScheme = currentScheme();
	startClock();
	wireGeolocation();
	window.addEventListener(CHANGE_EVENT, repaintAll);
	watchScheme(onThemeChange);
}

// Mount when the page is there and after every swap (page.ts). On the page the reader
// arrives on, the times are worked out once the browser has a moment: the build has already
// written a time in the mast, and the first paint and the first tap come before correcting
// it. After a swap the new mast is painted in the same frame as its page, from the day
// already in hand, so the build's time never shows.
let arrived = false;
onPage((signal) => {
	if (arrived) {
		boot();
		return;
	}
	arrived = true;
	whenIdle(() => {
		if (!signal.aborted) boot();
	}, 500);
});

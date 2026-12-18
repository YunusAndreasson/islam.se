// This job has no user inputs. Every run fetches the same national grid.

import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

import { SWEDEN_OUTLINE } from "../../apps/web/src/lib/bonetider/sweden-outline.ts";

const base = "https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1/";
const hour = 3600000;
// SMHI's symbol codes from 8 up are all precipitation; these two carry thunder.
const THUNDER = new Set([11, 21]);
export const HOURS = 48;
export const DAYS = 8;
// Seven planes an hour. The last packs two SMHI fields into one byte (see `sky`).
export const PLANES = 7;
const fields = [
	"air_temperature",
	"symbol_code",
	"probability_of_precipitation",
	"wind_speed",
	"wind_speed_of_gust",
	"precipitation_amount_mean",
	"wind_from_direction",
	"cloud_area_fraction",
];
// Temperature, both winds and the sky byte change little from one hour to the
// next, so the hourly difference compresses better than the value (see `delta`).
// Measured on a December run: 776 kB of Brotli without, 645 kB with.
export const DELTA = [0, 3, 4, 6];

// Include neighbouring cells across the border so coastal forecasts can use the nearest cell.
export function covered([x, y]) {
	if (x < 10 || x > 25 || y < 55 || y > 70) return false;
	const scale = Math.cos((y * Math.PI) / 180);
	return SWEDEN_OUTLINE.some((ring) => {
		let inside = false;
		let [a, b] = ring.at(-1);
		for (const [c, d] of ring) {
			if (b > y !== d > y && x < a + ((c - a) * (y - b)) / (d - b)) inside = !inside;
			const dx = (c - a) * scale,
				dy = d - b;
			const u = (x - a) * scale,
				v = y - b;
			const t = Math.max(0, Math.min(1, (u * dx + v * dy) / (dx * dx + dy * dy || 1)));
			if ((u - t * dx) ** 2 + (v - t * dy) ** 2 < 0.14 ** 2) return true;
			a = c;
			b = d;
		}
		return inside;
	});
}

async function download(path) {
	for (let attempt = 0; ; attempt++) {
		try {
			const response = await fetch(base + path, {
				headers: { "Accept-Encoding": "gzip" },
				signal: AbortSignal.timeout(30000),
			});
			if (!response.ok) throw new Error(path + " HTTP " + response.status);
			return await response.json();
		} catch (error) {
			if (attempt === 2) throw error;
			await wait(3000 * (attempt + 1));
		}
	}
}

// One byte per measurement, field-major for compression. 255 indicates missing data.
// Half degrees offset by 64°C, symbol, percent, half m/s, half m/s, tenths of mm.
export function encode(field, n) {
	// SNOW1g uses 9999 for a missing reading, including wind, gusts and rain.
	if (!Number.isFinite(n) || n === 9999) return 255;
	if (field === 0) return n >= -64 && n <= 63 ? Math.round(2 * n) + 128 : 255;
	if (field === 1) return Number.isInteger(n) && n >= 1 && n <= 27 ? n : 255;
	if (field === 2) return n >= 0 && n <= 100 ? Math.round(n) : 255;
	if (n < 0) return 255;
	return Math.min(254, Math.round(n * (field === 5 ? 10 : 2)));
}

// Wind direction as one of sixteen compass points (16 when unknown) and cloud
// cover in oktas share a byte: direction * 9 + oktas. Cloud is the part every
// reader of this plane needs, so a missing cloud reading voids the byte.
export function sky(direction, oktas) {
	if (!Number.isFinite(oktas) || oktas < 0 || oktas > 8) return 255;
	const known = Number.isFinite(direction) && direction >= 0 && direction <= 360;
	return (known ? Math.round(direction / 22.5) % 16 : 16) * 9 + Math.round(oktas);
}

// Replace each present byte with its difference from the previous present byte
// of the same cell, modulo 255. The first present value is its own difference
// from zero, and 255 keeps meaning "missing" without breaking the chain.
export function delta(planes) {
	const last = new Uint8Array(planes[0].length);
	return planes.map((plane) =>
		Buffer.from(
			Array.from(plane, (v, i) => {
				if (v === 255) return 255;
				const d = (v - last[i] + 255) % 255;
				last[i] = v;
				return d;
			}),
		),
	);
}

const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Stockholm" });
const clock = new Intl.DateTimeFormat("en-GB", {
	timeZone: "Europe/Stockholm",
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
});

// Stockholm midnight that opens the calendar day after the one containing `t`.
export function nextMidnight(t) {
	const today = dayKey.format(t);
	let at = Math.floor(t / hour) * hour;
	while (dayKey.format(at) === today || clock.format(at) !== "00:00") at += hour;
	return at;
}

export async function build(get = download, now = Date.now(), deltas = DELTA) {
	const { coordinates } = await get("geotype/multipoint.json?downsample=4");
	const indices = [];
	coordinates.forEach((point, i) => {
		if (point.length !== 2 || !point.every(Number.isFinite)) throw new Error("Invalid geometry");
		if (covered(point)) indices.push(i);
	});
	if (!indices.length) throw new Error("Empty grid");
	const grid = JSON.stringify({
		points: indices.map((i) => coordinates[i]),
		outline: SWEDEN_OUTLINE,
	});
	const id = createHash("sha256").update(grid).digest("hex").slice(0, 20);
	const { time } = await get("times.json");
	const all = time.map((t) => Date.parse(t));
	const times = all.slice(0, HOURS);
	const start = times[0] - hour;
	if (
		times.length !== HOURS ||
		times.some((t, i) => t !== start + (i + 1) * hour) ||
		start > now ||
		now - start > 6 * hour
	)
		throw new Error("Unexpected forecast window");
	let reference, created;
	async function plane(at, name, hourly) {
		const stamp = new Date(at).toISOString().replace(/[-:]|\.000/g, "");
		const data = await get(
			"geotype/multipoint/time/" +
				stamp +
				"/parameter/" +
				name +
				"/data.json?with-geo=false&downsample=4",
		);
		const [row] = data.timeSeries;
		const values = row.data[name];
		reference ??= data.referenceTime;
		created ??= Date.parse(data.createdTime);
		if (
			reference !== data.referenceTime ||
			created !== Date.parse(data.createdTime) ||
			!Number.isFinite(Date.parse(reference)) ||
			!Number.isFinite(created) ||
			Date.parse(row.time) !== at ||
			values.length !== coordinates.length ||
			(hourly &&
				row.intervalParametersStartTime &&
				Date.parse(row.intervalParametersStartTime) !== at - hour)
		)
			throw new Error("Mixed SMHI run or grid at " + stamp + " " + name);
		if (get === download) await wait(100);
		return indices.map((i) => values[i]);
	}

	// planes[field][hour], so a field can be difference-coded along time.
	const planes = Array.from({ length: PLANES }, () => []);
	// Temperature, symbol and precipitation risk at every step, for the daily outlook.
	const steps = [];
	for (const at of times) {
		const raw = [];
		for (const name of fields) raw.push(await plane(at, name, true));
		const bytes = raw.slice(0, 6).map((values, f) => Buffer.from(values.map((n) => encode(f, n))));
		bytes.push(Buffer.from(raw[6].map((direction, i) => sky(direction, raw[7][i]))));
		for (const f of [0, 1])
			if (bytes[f].every((b) => b === 255)) throw new Error("Missing " + fields[f]);
		bytes.forEach((b, f) => {
			planes[f].push(b);
		});
		steps.push({ at, bytes });
	}

	// Beyond the hourly window the outlook needs three fields at three-hour
	// spacing or coarser. SMHI switches to six-hour steps after about 64 hours.
	const first = nextMidnight(start + hour - 1);
	let last = first;
	for (let d = 0; d < DAYS; d++) last = nextMidnight(last);
	for (const at of all.slice(HOURS)) {
		if (at > last) break;
		if (new Date(at).getUTCHours() % 3) continue;
		const bytes = [];
		for (const f of [0, 1, 2])
			bytes.push(Buffer.from((await plane(at, fields[f], false)).map((n) => encode(f, n))));
		steps.push({ at, bytes });
	}

	// Four planes a day: lowest and highest temperature, the day's symbol and
	// its highest precipitation risk. A step is labelled by the end of its
	// interval, so midnight belongs to the day it closes.
	//
	// The symbol and the risk describe the WAKING day, 06–21 Swedish time, and
	// are chosen together. The symbol nearest midday beside the highest risk of
	// all 24 hours printed a plain cloud next to "72 %" for rain at three in the
	// morning. Precipitation names the day when it fills a fifth of those hours
	// (three of the fifteen, which is also one step of the five once SMHI's
	// steps are three hours long), or when there is thunder at all; otherwise
	// midday does.
	const daily = [];
	const size = indices.length;
	let from = first;
	for (let d = 0; d < DAYS; d++) {
		const until = nextMidnight(from);
		const day = steps.filter(({ at }) => at > from && at <= until);
		const noon = from + (until - from) / 2;
		const midday = day.toSorted((a, b) => Math.abs(a.at - noon) - Math.abs(b.at - noon))[0];
		const awake = day.filter(({ at }) => at > noon - 6 * hour && at <= noon + 9 * hour);
		const low = Buffer.alloc(size, 255);
		const high = Buffer.alloc(size, 255);
		const symbol = Buffer.alloc(size, 255);
		const risk = Buffer.alloc(size, 255);
		// A day needs its midday and both ends to mean a low, a high and a symbol.
		if (day.length >= 3 && Math.abs(midday.at - noon) <= 3 * hour) {
			for (let i = 0; i < size; i++) {
				for (const { bytes } of day) {
					const t = bytes[0][i];
					if (t !== 255) {
						if (low[i] === 255 || t < low[i]) low[i] = t;
						if (high[i] === 255 || t > high[i]) high[i] = t;
					}
				}
				let wet = 0;
				let worst;
				for (const step of awake) {
					const code = step.bytes[1][i];
					const p = step.bytes[2][i];
					if (p !== 255 && (risk[i] === 255 || p > risk[i])) risk[i] = p;
					if (code === 255 || code < 8) continue;
					wet++;
					const rank = (THUNDER.has(code) ? 1000 : 0) + (p === 255 ? 0 : p);
					if (!worst || rank > worst.rank) worst = { rank, code };
				}
				symbol[i] =
					worst && (worst.rank >= 1000 || wet * 5 >= awake.length)
						? worst.code
						: midday.bytes[1][i];
			}
		}
		daily.push(low, high, symbol, risk);
		from = until;
	}

	for (const f of deltas) planes[f] = delta(planes[f]);
	const blocks = [];
	for (let h = 0; h < HOURS; h++)
		for (let f = 0; f < PLANES; f++) blocks.push(planes[f][h].toString("base64"));
	return {
		grid,
		id,
		forecast: JSON.stringify({
			v: 2,
			id,
			start,
			created,
			blocks,
			daily: { first, blocks: daily.map((b) => b.toString("base64")) },
		}),
	};
}

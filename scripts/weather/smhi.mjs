// This job has no user inputs. Every run fetches the same national grid.

import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

import { SWEDEN_OUTLINE } from "../../apps/web/src/lib/bonetider/sweden-outline.ts";

const base = "https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1/";
const hour = 3600000;
const fields = [
	"air_temperature",
	"symbol_code",
	"probability_of_precipitation",
	"wind_speed",
	"wind_speed_of_gust",
	"precipitation_amount_mean",
];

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

export async function build(get = download, now = Date.now()) {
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
	const times = time.slice(0, 48).map((t) => Date.parse(t));
	const start = times[0] - hour;
	if (
		times.length !== 48 ||
		times.some((t, i) => t !== start + (i + 1) * hour) ||
		start > now ||
		now - start > 6 * hour
	)
		throw new Error("Unexpected forecast window");
	let reference, created;
	const blocks = [];
	for (const at of times) {
		const stamp = new Date(at).toISOString().replace(/[-:]|\.000/g, "");
		for (const [f, name] of fields.entries()) {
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
				(row.intervalParametersStartTime &&
					Date.parse(row.intervalParametersStartTime) !== at - hour)
			)
				throw new Error("Mixed SMHI run or grid at " + stamp + " " + name);
			const bytes = Buffer.from(indices.map((i) => encode(f, values[i])));
			if (f < 2 && bytes.every((b) => b === 255)) throw new Error("Missing " + name);
			blocks.push(bytes.toString("base64"));
			if (get === download) await wait(100);
		}
	}
	return { grid, id, forecast: JSON.stringify({ id, start, created, blocks }) };
}

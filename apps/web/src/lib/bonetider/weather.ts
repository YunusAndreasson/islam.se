import { haversineKm } from "../geom";
import { PLACES } from "./places";
import type { FieldLocation } from "./render-field";

const HOUR = 3600000;
type Point = [number, number];
type Grid = { points: Point[]; outline: Point[][] };
type Snapshot = { id: string; created: number; start: number; blocks: string[] };

const conditions = [
	"",
	"Klart",
	"Nästan klart",
	"Växlande molnighet",
	"Halvklart",
	"Molnigt",
	"Mulet",
	"Dimma",
	"Lätta regnskurar",
	"Regnskurar",
	"Kraftiga regnskurar",
	"Åskskurar",
	"Lätta byar av snöblandat regn",
	"Byar av snöblandat regn",
	"Kraftiga byar av snöblandat regn",
	"Lätta snöbyar",
	"Snöbyar",
	"Kraftiga snöbyar",
	"Lätt regn",
	"Regn",
	"Kraftigt regn",
	"Åska",
	"Lätt snöblandat regn",
	"Snöblandat regn",
	"Kraftigt snöblandat regn",
	"Lätt snöfall",
	"Snöfall",
	"Kraftigt snöfall",
];

function fresh(f: Snapshot, now: number) {
	return (
		Number.isFinite(f.created) &&
		Number.isFinite(f.start) &&
		now >= f.created - 300000 &&
		f.start <= now &&
		now < Math.min(f.created + 6 * HOUR, f.start + 7 * HOUR)
	);
}

// Same national files and coastal tolerance as mobile. Never send a town, GPS fix or prayer time.
function cell(grid: Grid, { latitude: y, longitude: x }: FieldLocation) {
	const inside = grid.outline.some((ring) => {
		let odd = false;
		const last = ring.at(-1);
		if (!last) return false;
		let [a, b] = last;
		for (const [c, d] of ring) {
			if (b > y !== d > y && x < a + ((c - a) * (y - b)) / (d - b)) odd = !odd;
			a = c;
			b = d;
		}
		return odd;
	});
	if (!(inside || PLACES.some((p) => haversineKm(y, x, p.lat, p.lon) <= 3))) return -1;
	let index = -1;
	let best = 0.15 ** 2;
	const scale = Math.cos((y * Math.PI) / 180);
	grid.points.forEach(([lon, lat], i) => {
		const distance = ((lon - x) * scale) ** 2 + (lat - y) ** 2;
		if (distance < best) {
			best = distance;
			index = i;
		}
	});
	return index;
}

export function forecastAt(
	f: Snapshot,
	grid: Grid,
	place: FieldLocation,
	time: number,
	now: number,
) {
	const hours = (time - f.start) / HOUR;
	if (!(fresh(f, now) && hours >= 0 && hours <= 48) || time < now) return;
	const index = cell(grid, place);
	if (index < 0) return;
	// scripts/weather: six base64 planes per hour, labelled by interval end.
	function read(i: number) {
		const block = f.blocks[i];
		if (!block || block.length !== 4 * Math.ceil(grid.points.length / 3)) return;
		const value = atob(block).charCodeAt(index);
		return value < 255 ? value : undefined;
	}
	const offset = Math.max(0, Math.ceil(hours) - 1) * 6;
	const temp = read(offset);
	const condition = conditions[read(offset + 1) ?? 0];
	if (temp === undefined || !condition) return;
	const prev = read(offset - 6) ?? temp;
	const degrees = Math.round((temp + (prev - temp) * (Math.ceil(hours) - hours) - 128) / 2);
	const probability = read(offset + 2);
	return [
		condition,
		`${degrees} °C`,
		probability !== undefined && probability <= 100 ? `${probability} % risk för nederbörd` : "",
	]
		.filter(Boolean)
		.join(" · ");
}

async function file(name: string) {
	const response = await fetch(`/api/weather/v1/${name}`, {
		referrerPolicy: "no-referrer",
		credentials: "omit",
		signal: AbortSignal.timeout(12000),
	});
	if (!response.ok) throw new Error("Weather unavailable");
	return response.json();
}

async function load() {
	const f: Snapshot = await file("sweden");
	if (
		!(/^[a-f0-9]{20}$/.test(f.id) && fresh(f, Date.now()) && Array.isArray(f.blocks)) ||
		f.blocks.length !== 288
	)
		return;
	const grid: Grid = await file(`grid-${f.id}`);
	return { f, grid };
}

let pending: ReturnType<typeof load> | undefined;
let refresh = 0;
export async function prayerWeather(place: FieldLocation, time: number) {
	if (!pending || Date.now() >= refresh) {
		refresh = Date.now() + 30 * 60000;
		pending = load().catch(() => undefined);
	}
	const data = await pending;
	if (!data) {
		// Avoid retrying a failed national download on every timetable refresh.
		refresh = Math.min(refresh, Date.now() + 5 * 60000);
		return;
	}
	if (!fresh(data.f, Date.now())) {
		pending = undefined;
		return;
	}
	return forecastAt(data.f, data.grid, place, time, Date.now());
}

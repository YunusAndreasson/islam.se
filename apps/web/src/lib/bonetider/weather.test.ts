import { describe, expect, it } from "vitest";
import { forecastAt } from "./weather";

const hour = 3600000;
const place = { name: "Stockholm", latitude: 59.33, longitude: 18.06 };
const grid = {
	points: [
		[15, 58],
		[18.06, 59.33],
	] as [number, number][],
	outline: [],
};
const plane = (n: number) => btoa(String.fromCharCode(255, n));
// Seven planes an hour. The second hour's temperature is 120, stored as the change from 128.
const snapshot = {
	v: 2,
	id: "ef3f500982498efdec34",
	created: 0,
	start: 0,
	blocks: [128, 1, 0, 255, 255, 255, 255, 247, 26, 70, 255, 255, 255, 255].map(plane),
};

describe("SMHI at the next prayer", () => {
	it("selects the local cell and uses the interval ending on the hour", async () => {
		expect(await forecastAt(snapshot, grid, place, hour, 0)).toBe(
			"Klart · 0 °C · 0 % risk för nederbörd",
		);
		expect(await forecastAt(snapshot, grid, place, 1.5 * hour, 0)).toBe(
			"Snöfall · -2 °C · 70 % risk för nederbörd",
		);
	});
	it("omits missing probability and rejects missing temperature", async () => {
		const blocks = [...snapshot.blocks];
		blocks[2] = plane(255);
		expect(await forecastAt({ ...snapshot, blocks }, grid, place, hour, 0)).toBe("Klart · 0 °C");
		blocks[0] = plane(255);
		expect(await forecastAt({ ...snapshot, blocks }, grid, place, hour, 0)).toBeUndefined();
	});
	it("carries the temperature across an hour with no reading", async () => {
		const blocks = [...snapshot.blocks, ...[2, 1, 0, 255, 255, 255, 255].map(plane)];
		blocks[7] = plane(255);
		// 128, missing, then two half-degrees up from the last present hour.
		expect(await forecastAt({ ...snapshot, blocks }, grid, place, 2 * hour, 0)).toBeUndefined();
		expect(await forecastAt({ ...snapshot, blocks }, grid, place, 3 * hour, 0)).toBe(
			"Klart · 1 °C · 0 % risk för nederbörd",
		);
	});
	it("drops expired, future, out-of-range and distant forecasts", async () => {
		const blocks = Array.from({ length: 336 }, () => plane(1));
		expect(
			await forecastAt({ ...snapshot, blocks }, grid, place, 8 * hour, 6 * hour),
		).toBeUndefined();
		expect(await forecastAt({ ...snapshot, created: hour }, grid, place, hour, 0)).toBeUndefined();
		expect(await forecastAt(snapshot, grid, place, 49 * hour, 0)).toBeUndefined();
		expect(await forecastAt(snapshot, grid, { ...place, latitude: 60 }, hour, 0)).toBeUndefined();
	});
});

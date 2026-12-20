import { geoOrthographic, geoPath } from "d3-geo";
import { expect, it } from "vitest";
import { kustlinje } from "./nyheter-glob";
import land from "./nyheter-land.json";

it("keeps land and sea distinct across hemispheres", () => {
	// An inverted island fills the globe even though the path is valid SVG.
	for (const [lat, lng] of [
		[51, 0],
		[-35, 149],
		[23, 90],
		[0, 180],
	] as const) {
		const path = geoPath(geoOrthographic().rotate([-lng, -lat]));
		const coverage =
			path.area({ type: "MultiPolygon", coordinates: land }) / path.area({ type: "Sphere" });
		expect(coverage).toBeGreaterThan(0.05);
		expect(coverage).toBeLessThan(0.75);
		expect(kustlinje(lat, lng)).toMatch(/^M/);
	}
});

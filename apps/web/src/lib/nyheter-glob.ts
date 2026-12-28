import { geoOrthographic, geoPath } from "d3-geo";
import land from "./nyheter-land.json";

// Natural Earth 1:110m (public domain), land from zuhd.news shared/data/countries-110m.json.
// Outer rings simplified at 0.76° and rounded to tenths for an 80px globe.
export function kustlinje(lat: number, lng: number): string | null {
	const projection = geoOrthographic()
		.translate([50, 50])
		.scale(49)
		.rotate([-lng, -lat])
		.clipAngle(90);
	return geoPath(projection).digits(1)({ type: "MultiPolygon", coordinates: land });
}

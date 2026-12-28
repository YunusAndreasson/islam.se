import { cameraForBBox } from "../../lib/bonetider/camera";
import { mercX, mercY } from "../../lib/bonetider/map/projection";
import {
	BORDERS_DETAIL,
	LAKES_DETAIL,
	NEIGHBORS_DETAIL,
	SWEDEN_DETAIL,
} from "../../lib/bonetider/map-detail-page";
import { SWEDEN_BBOX } from "../../lib/bonetider/sweden-outline";
import { getMosques } from "../../lib/moskeer";

// The desktop overview uses the solar map's Natural Earth geometry. Its centre
// and vertical padding match the live map, even as the side margins are cropped.
const camera = cameraForBBox(SWEDEN_BBOX, { w: 1000, h: 540, padX: 24, padTop: 24, padBottom: 24 });
function project(lng: number, lat: number) {
	return {
		x: Math.round(500 + (mercX(lng) - camera.cx) * camera.scale),
		y: Math.round(270 + (mercY(lat) - camera.cy) * camera.scale),
	};
}
function path(ring: readonly (readonly [number, number])[]) {
	const points = ring.map(([lng, lat]) => {
		const { x, y } = project(lng, lat);
		return `${x},${y}`;
	});
	return "M" + points.filter((p, i) => points[i - 1] !== p).join(" ");
}

export function GET() {
	// Merge overlapping symbols around their weighted centre. Every mosque
	// contributes exactly once, including multiple addresses in the same city.
	const dots = getMosques().map(({ lng, lat }) => ({ ...project(lng, lat), count: 1 }));
	const radius = (n: number) => (n === 1 ? 5 : n < 10 ? 12 : n < 30 ? 15 : 18);
	for (let i = 0; i < dots.length; i++) {
		const dot = dots[i]!;
		const j = dots.findIndex(
			(other, k) =>
				k !== i &&
				Math.hypot(dot.x - other.x, dot.y - other.y) < radius(dot.count) + radius(other.count) + 4,
		);
		if (j < 0) continue;
		const other = dots[j]!;
		const total = dot.count + other.count;
		dot.x += ((other.x - dot.x) * other.count) / total;
		dot.y += ((other.y - dot.y) * other.count) / total;
		dot.count = total;
		dots.splice(j, 1);
		i = -1;
	}
	const symbols = dots
		.map(
			({ x, y, count }) =>
				`<g transform="translate(${Math.round(x)} ${Math.round(y)})"><circle r="${radius(count)}"/>${count > 1 ? `<text y="4">${count}</text>` : ""}</g>`,
		)
		.join("");
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="540" viewBox="0 0 1000 540">
	<style>
	svg { background:#bcd0de; color:#6f6555 }
	path {fill:#e4dcca;stroke:#b9a687;stroke-width:.7}
	.se {fill:#eee8d8} .water {fill:#bcd0de;stroke:none} .border {fill:none}
	text {font:12px system-ui,sans-serif;text-anchor:middle;fill:currentColor}
	.sea {font:italic 14px Georgia,serif;fill:#465e70;letter-spacing:1px}
	circle {fill:#805a09;stroke:#fffaf0;stroke-width:1.5}
	g text {font-weight:600;fill:#fffaf0}
	@media(prefers-color-scheme:dark){
	svg {background:#15171a;color:#aaa399}path {fill:#26241e;stroke:#514c42}
	.se {fill:#3d382e}.water {fill:#15171a}.sea {fill:#94a6b4}
	circle {fill:#e1b761;stroke:#1d1912}g text {fill:#1d1912}
	}
	</style>
	<path d="${NEIGHBORS_DETAIL.map(path).join("Z")}Z"/>
	<path class="se" d="${SWEDEN_DETAIL.map(path).join("Z")}Z"/>
	<path class="border" d="${BORDERS_DETAIL.map(path).join("")}"/>
	<path class="water" d="${LAKES_DETAIL.filter((l) => l.z <= 4.7)
		.map((l) => path(l.ring))
		.join("Z")}Z"/>
	<text x="396" y="311">N O R G E</text><text x="651" y="249">F I N L A N D</text>
	<text class="sea" x="307" y="158">Norska havet</text><text class="sea" x="290" y="451">Nordsjön</text>
	<text class="sea" x="565" y="451">Östersjön</text>
	${symbols}</svg>`;
	return new Response(svg, { headers: { "Content-Type": "image/svg+xml" } });
}

import { placesByCounty } from "../../lib/bonetider/places-index";
import { orderPlaces } from "../../lib/bonetider/place-search";

export function GET() {
	const entries = orderPlaces(
		placesByCounty().flatMap(({ county, places }) =>
			places.map(({ name, slug }) => ({ name, county, href: `/bonetider/${slug}/` })),
		),
	);
	return Response.json(entries.map(({ name, county, href }) => [name, county, href]));
}

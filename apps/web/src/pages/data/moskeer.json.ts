import { getMosques, locationLabel, swedishAddress } from "../../lib/moskeer";
import { burialLocationLabel, getBurialGrounds, sectionLabel } from "../../lib/begravningsplatser";

export function GET() {
	const mosques = getMosques();
	const payload = mosques.map((m) => ({
		id: m.id,
		name: m.name,
		lng: m.lng,
		lat: m.lat,
		location: locationLabel(m),
		// The address as the list beside the map writes it (»Fridhemsgatan 21, 374 41
		// Karlshamn«), not OpenStreetMap's raw form (»21, Fridhemsgatan, Högadal, …«).
		address: swedishAddress(m) ?? undefined,
		opened: m.opened,
		organisation: m.organisation,
	}));

	// The Muslim burial grounds, drawn on the same map as a second kind of place (see
	// lib/begravningsplatser). The list beside the map stays the mosques': that is the directory
	// this page is, and a cemetery filed among the mosques of its län would be a wrong answer to
	// "which mosques are in Skåne". The map is where the two meet.
	const burialPayload = getBurialGrounds().map((b) => ({
		id: b.id,
		name: b.name,
		section: sectionLabel(b),
		lng: b.lng,
		lat: b.lat,
		lan: b.lan,
		location: burialLocationLabel(b),
		address: b.address,
		opened: b.opened,
		source: b.source,
	}));

	return Response.json({ mosques: payload, burials: burialPayload });
}

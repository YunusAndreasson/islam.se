import { getCollection } from "astro:content";
import { shareCardEndpoint, svarCard } from "../../../lib/share-card";

// One share card per answer: its picture where it has one, a title card where it has none.
export async function getStaticPaths() {
	const entries = await getCollection("svar");
	return Promise.all(
		entries.map(async (entry) => ({
			params: { slug: entry.id },
			props: { card: await svarCard(entry) },
		})),
	);
}

export const GET = shareCardEndpoint;

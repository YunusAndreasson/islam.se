import { getCollection } from "astro:content";
import { fordjupningCard, shareCardEndpoint } from "../../../lib/share-card";

// One share card per fördjupning: its picture where it has one, a title card where it has none.
export async function getStaticPaths() {
	const entries = await getCollection("fordjupning");
	return Promise.all(
		entries.map(async (entry) => ({
			params: { slug: entry.id },
			props: { card: await fordjupningCard(entry) },
		})),
	);
}

export const GET = shareCardEndpoint;

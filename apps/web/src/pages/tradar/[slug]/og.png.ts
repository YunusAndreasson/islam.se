import { getCollection } from "astro:content";
import { shareCardEndpoint, tradCard } from "../../../lib/share-card";

// One share card per essay series: its picture where it has one, a title card where it has none.
export async function getStaticPaths() {
	const threads = await getCollection("tradar");
	return threads.map((thread) => ({
		params: { slug: thread.id },
		props: { card: tradCard(thread) },
	}));
}

export const GET = shareCardEndpoint;

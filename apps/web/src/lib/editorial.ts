/** Shared display names. Podcast directories keep the title in podcast.ts. */
export const publication = {
	essay: "Essä",
	answer: "Frågor och svar",
	feature: "Fördjupning",
} as const;

export const latest = {
	href: "/senaste/",
	label: "Senast publicerat",
	sub: "De senaste essäerna, fördjupningarna och svaren på frågor om islam.",
};

export const podcastHeading = "Inlästa essäer";
export const moreFromSite = "Mer från islam.se";

export function readingTimeLabel(minutes: number): string {
	return `lästid ${minutes}\u00a0min`;
}

export function essayMeta(essay: { category?: string; readingTime: number }): string {
	return [essay.category, readingTimeLabel(essay.readingTime)].filter(Boolean).join(" · ");
}

import { z } from "zod";

/**
 * What the models hand back at each step of the cycle. The prompts in
 * packages/orchestrator/prompts/redaktion/ describe these fields in words; this file is
 * what the worker accepts. Change both together.
 */

export const ESSAY_TYPES = [
	"nyhetskommentar",
	"granskning",
	"arkivfynd",
	"bok-eller-myt",
	"inre-liv",
	"fiqhfraga",
	"natur",
	"framtid",
	"hogtid-och-ar",
	"sjalvkritik",
	"portratt",
] as const;
export const EssayType = z.enum(ESSAY_TYPES);
export type EssayType = z.infer<typeof EssayType>;

export const ESSAY_TYPE_LABELS: Record<EssayType, string> = {
	nyhetskommentar: "News comment",
	granskning: "Evidence report",
	arkivfynd: "Archive find",
	"bok-eller-myt": "Book or myth",
	"inre-liv": "Inner life",
	fiqhfraga: "Fiqh question",
	natur: "Nature",
	framtid: "Future",
	"hogtid-och-ar": "Ritual and the year",
	sjalvkritik: "Self-criticism",
	portratt: "Reported portrait",
};

/** The steps in the order they happen. The strip on every essay counts along these. */
export const STEPS = ["Angle", "Evidence", "Writing", "Reading", "Cover", "Publishing"] as const;

/** Where an idea starts. Never a theme: something that can be opened and read. */
const SeedKind = z.enum([
	"passage",
	"archive",
	"dataset",
	"date",
	"news",
	"correction",
	"search-query",
	"open-thread",
]);

const Seed = z.object({
	kind: SeedKind,
	/** The passage, event, figure or date itself, in a sentence or two. */
	text: z.string().min(1),
	/** Where it can be opened: a URL, a book with volume and page, or an essay slug. */
	where: z.string().min(1),
});

/** ideer.md, one call per direction. */
export const IdeaDraft = z.object({
	title: z.string().min(1),
	/** One sentence somebody could disagree with. */
	claim: z.string().min(1),
	seed: Seed,
	/** What earlier essays have not said, naming the closest ones. */
	whyNew: z.string().min(1),
	/** Who will object, and to what. */
	whoObjects: z.string().min(1),
	/** The habit or idea among Muslims in Sweden, or the stereotype, that it challenges. */
	challenges: z.string().min(1),
	type: EssayType,
	/** Slugs of earlier essays it touches, with how. Shown to the owner, never a reason to drop. */
	touches: z.array(z.object({ slug: z.string(), how: z.string() })),
	/** Where the claim stands in the Sunni tradition: agreed, disputed (and by whom), or not a ruling. */
	standing: z.string().min(1),
});
export type IdeaDraft = z.infer<typeof IdeaDraft>;
export const IdeaBatch = z.object({ ideas: z.array(IdeaDraft).min(1) });

/** ideer-par.md: one blind comparison. */
export const PairVerdict = z.object({
	winner: z.enum(["A", "B"]),
	reason: z.string().min(1),
});

/** vinklar.md: three angles on one approved idea, or a new round after the owner's comment. */
const AngleDraft = z.object({
	name: z.string().min(1),
	claim: z.string().min(1),
	/** The strongest objection, and who has made it. */
	objection: z.string().min(1),
	/** 60–120 words of finished Swedish, as the essay could begin. */
	opening: z.string().min(1),
	type: EssayType,
	buildsOn: z.array(z.object({ slug: z.string(), how: z.string() })),
	/** The sources that would carry it, each somewhere one can open. */
	sources: z.array(z.string()).min(1),
	/** What this angle leaves out. */
	leavesOut: z.string().min(1),
});
export const AngleRound = z.object({
	angles: z.array(AngleDraft).min(1).max(4),
	/** Answers the owner's last comment in one to three English sentences. "" in the first round. */
	reply: z.string(),
});

/** uppdrag.md: the agreed approach as the pipeline's brief. */
export const Assignment = z.object({
	title: z.string().min(1),
	thesis: z.string().min(1),
	angle: z.string().min(1),
	keywords: z.array(z.string()).min(3).max(10),
	difficulty: z.enum(["standard", "challenging", "expert"]),
	/** Hard limits, among them what the owner said no to. */
	requirements: z.string().min(1),
	type: EssayType,
});
/** `afterEvidence`: rewritten once the owner had answered the evidence page. `afterReading`:
 *  the version whose comments it was last rewritten from. */
export type Assignment = z.infer<typeof Assignment> & {
	afterEvidence?: boolean;
	afterReading?: number;
};

/** motpart.md: read after research, before a word is written. */
export const EvidencePage = z.object({
	/** Does the claim hold on what was found? */
	verdict: z.enum(["holds", "holds-with-changes", "does-not-hold"]),
	/** English, for the owner. Two to four sentences. */
	summary: z.string().min(1),
	finds: z.array(z.object({ what: z.string(), source: z.string(), why: z.string() })).max(6),
	weakSpots: z.array(z.string()),
	/** The opponent's case at its strongest, as that person would put it. */
	opponent: z.string().min(1),
	/** How the claim should change, or "" when it holds as it stands. */
	proposedChange: z.string(),
	/** Somebody worth fifteen minutes of the owner's time, or null. */
	interview: z
		.object({ who: z.string(), why: z.string(), questions: z.array(z.string()).max(6) })
		.nullable(),
});
export type EvidencePage = z.infer<typeof EvidencePage>;

export const COMMENT_KINDS = ["swedish", "position", "fact", "structure", "good"] as const;
export const CommentKind = z.enum(COMMENT_KINDS);
export type CommentKind = z.infer<typeof CommentKind>;

/** revidera.md: the owner's comments answered as patches. */
export const Revision = z.object({
	patches: z.array(
		z.object({
			/** The comment it answers; null for a sister fault elsewhere in the text. */
			commentId: z.number().int().nullable(),
			original: z.string().min(1),
			replacement: z.string(),
			reason: z.string().min(1),
			/** True when the sentence now claims something else than before. */
			meaningChanged: z.boolean(),
		}),
	),
	/** One entry per comment, in English: what was done, or why nothing was. */
	replies: z.array(z.object({ commentId: z.number().int(), reply: z.string().min(1) })),
});
export type Revision = z.infer<typeof Revision>;

/** regel.md: what a finished round of comments teaches. */
export const LessonProposal = z.object({
	rules: z.array(
		z.object({
			/** One sentence in Swedish that a writer can follow. */
			rule: z.string().min(1),
			/** Where it does not apply, or "". */
			exceptions: z.string(),
			why: z.string().min(1),
			kind: CommentKind,
			scope: z.enum(["here", "type", "always"]),
			check: z.enum(["code", "model", "guidance"]),
			/** A Python/JS-compatible regular expression when check is "code", else "". */
			pattern: z.string(),
			caseIds: z.array(z.number().int()).min(1),
			/** The id of an existing rule this sharpens or repeats, else null. */
			mergesInto: z.number().int().nullable(),
		}),
	),
	positions: z.array(
		z.object({
			topic: z.string().min(1),
			position: z.string().min(1),
			reason: z.string().min(1),
			caseIds: z.array(z.number().int()).min(1),
		}),
	),
});
export type LessonProposal = z.infer<typeof LessonProposal>;

/** regelkontroll.md: the last pass before the owner reads. */
export const RuleCheck = z.object({
	hits: z.array(
		z.object({
			ruleId: z.number().int(),
			original: z.string().min(1),
			replacement: z.string(),
			reason: z.string().min(1),
		}),
	),
});
export type RuleCheck = z.infer<typeof RuleCheck>;

/** hinder.md: what the checks that stop publishing stopped at, put right. */
export const Mended = z.object({
	patches: z.array(
		z.object({ original: z.string().min(1), replacement: z.string(), reason: z.string().min(1) }),
	),
});
export type Mended = z.infer<typeof Mended>;

/** sista.md: the reviewer's open list, worked through before the owner reads. */
export const LastLook = Mended.extend({
	questions: z
		.array(
			z.object({
				question: z.string().min(1),
				suggestion: z.string().min(1),
				kind: z.enum(["position", "fact", "structure"]),
				/** The sentence it concerns, or "" for the whole text. */
				quote: z.string(),
			}),
		)
		.max(4),
});
export type LastLook = z.infer<typeof LastLook>;
/** A question as the desk keeps it. `answer` is null until the owner has dealt with it. */
export type OwnerQuestion = LastLook["questions"][number] & { id: number; answer: string | null };

/** kall.md: what a stranger to the essay stops at. */
export const ColdReading = z.object({
	best: z.string(),
	weak: z.array(z.object({ quote: z.string().min(1), wrong: z.string().min(1) })),
});
export type ColdReading = z.infer<typeof ColdReading>;

/** omtag.md: the whole essay, written once more. */
export const Rework = z.object({
	title: z.string().min(1),
	description: z.string().min(1),
	body: z.string().min(1),
	/** For the owner, in English: what went, what came and why. */
	changed: z.string(),
	/** An objection the assignment stood in the way of, or "". */
	to_editor: z.string(),
	/** What was done about each comment, when the owner had read the text. */
	replies: z.array(z.object({ commentId: z.number().int(), reply: z.string().min(1) })),
});
export type Rework = z.infer<typeof Rework>;

/** andrat.md: sentences that say something else since the sources were checked. */
export const ChangedClaims = z.object({
	verdicts: z.array(
		z.object({
			id: z.number().int(),
			verdict: z.enum(["holds", "wrong", "unclear"]),
			note: z.string(),
			/** The smallest change that would make it right, or "". */
			change: z.string(),
		}),
	),
});
export type ChangedClaims = z.infer<typeof ChangedClaims>;

/** oppning.md: another way into a finished essay. Both are "" when there is none. */
export const OtherOpening = z.object({
	opening: z.string(),
	/** Notes for facts the essay did not use before, as they stand in the text: "[^ny1]: …". */
	notes: z.array(z.string()),
	way_in: z.string(),
});

/** Two openings of the same essay. The page never says whose is whose before the choice. */
export interface Openings {
	versionId: number;
	desk: string;
	other: string;
	/** Notes that only the other opening needs. */
	notes: string[];
	/** The one shown first. */
	first: "desk" | "other";
	picked: "desk" | "other" | "neither" | null;
}

/** omslag.md: two scenes for the cover. */
export const CoverPlan = z.object({
	scenes: z
		.array(
			z.object({
				/** The idea in one English sentence, for the owner. */
				idea: z.string().min(1),
				/** The whole brief for the image model, in English. */
				brief: z.string().min(1),
				alt: z.string().min(1),
				caption: z.string().min(1),
			}),
		)
		.length(2),
});
export type CoverPlan = z.infer<typeof CoverPlan>;

/** omslag-kontroll.md: what a model sees when it looks at the finished picture. */
export const CoverCheck = z.object({
	problems: z.array(
		z.object({
			what: z.enum([
				"womans-hair",
				"cross",
				"text-or-script",
				"hands-or-anatomy",
				"wrong-rite",
				"staged",
				"mark-in-corner",
				"looks-like-prophet-or-companion",
				"other",
			]),
			/** True when the picture could not be published with it. */
			serious: z.boolean(),
			detail: z.string().min(1),
		}),
	),
	/** What the picture shows, in one Swedish sentence: the alt text. */
	alt: z.string().min(1),
});
export type CoverCheck = z.infer<typeof CoverCheck>;

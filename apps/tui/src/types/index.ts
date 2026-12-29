import type {
	EnrichedIdea,
	EnrichedIdeationOutput,
	PublishedArticle,
} from "@islam-se/orchestrator";

export type { EnrichedIdea, PublishedArticle };

type Screen =
	| "home"
	| "topics"
	| "ideas"
	| "detail"
	| "pipeline"
	| "batchPipeline"
	| "articleCategories"
	| "articleList"
	| "articleRead";

export interface CategorySummary {
	name: string;
	displayName: string;
	count: number;
}

export interface TopicSummary {
	slug: string;
	name: string;
	ideaCount: number;
	doneCount: number;
	batchVersion: number;
	generatedAt: string;
}

type StageStatus = "pending" | "running" | "complete" | "failed";

export interface StageInfo {
	status: StageStatus;
	duration?: number;
	summary?: string;
	error?: string;
}

interface PreviewSnippet {
	stage:
		| "research"
		| "factCheck"
		| "authoring"
		| "review"
		| "polish"
		| "deepen"
		| "ground"
		| "swedishVoice"
		| "figures";
	type: "text" | "tool_use" | "tool_result";
	content: string;
	timestamp: number;
}

export interface PipelineStatus {
	topic: string;
	ideaTitle: string;
	stages: {
		research: StageInfo;
		factCheck: StageInfo;
		authoring: StageInfo;
		review: StageInfo;
		polish: StageInfo;
		deepen: StageInfo;
		ground: StageInfo;
		swedishVoice: StageInfo;
		figures: StageInfo;
	};
	logs: string[];
	previews: PreviewSnippet[];
	startedAt: Date;
}

export interface QueuedIdea {
	idea: EnrichedIdea;
	topicSlug: string;
	topicName: string;
}

export interface BatchItemResult {
	success: boolean;
	error?: string;
	articleSlug?: string;
	wordCount?: number;
	qualityScore?: number;
	duration: number;
}

export interface BatchStatus {
	items: QueuedIdea[];
	currentIndex: number;
	results: BatchItemResult[];
	startedAt: Date;
	currentPipelineStatus: PipelineStatus | null;
}

export interface AppState {
	screen: Screen;
	selectedTopic: string | null;
	selectedIdeaId: number | null;
	topics: TopicSummary[];
	currentIdeas: EnrichedIdea[] | null;
	currentIdeation: EnrichedIdeationOutput | null;
	pipelineStatus: PipelineStatus | null;
	batchQueue: QueuedIdea[];
	batchStatus: BatchStatus | null;
	error: string | null;
	// Article management
	selectedCategory: string | null;
	selectedArticleSlug: string | null;
	articleCategories: CategorySummary[];
	categoryArticles: PublishedArticle[];
	articleContent: string | null;
}

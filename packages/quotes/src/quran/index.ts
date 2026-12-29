/**
 * Quran database and extraction modules
 */

// Bernström (house translation for quotes) and sura names
export {
	getBernstromRange,
	resolveSurahNumber,
} from "./bernstrom.js";

// Database
export {
	cleanVerseText,
	closeQuranDatabase,
	deleteAllVerseEmbeddings,
	getAllVerses,
	getQuranStats,
	getVerse,
	initQuranDatabase,
	insertVerse,
	insertVerseEmbedding,
	type StoredVerse,
	searchVerses,
	searchVersesSemantic,
	type VerseWithScore,
} from "./database.js";

// Extractor
export {
	getParseStats,
	parseQuranText,
} from "./extractor.js";

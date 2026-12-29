/**
 * @islam-se/quotes
 *
 * Core library for fetching, extracting, storing, and searching quotes
 * with local embeddings support.
 */

// ============================================================================
// Fetcher
// ============================================================================

export {
	extractMetadataFromUrl,
	fetchText,
} from "./fetcher.js";

// ============================================================================
// Database
// ============================================================================

export {
	beginTransaction,
	closeDatabase,
	commitTransaction,
	getQuote,
	getStats,
	getUnknownAuthorSourceUrls,
	initDatabase,
	insertEmbedding,
	insertQuote,
	rebuildFts,
	rollbackTransaction,
	updateQuoteMetadataBySource,
} from "./database.js";

// ============================================================================
// Embeddings
// ============================================================================

// Local embeddings (no API key required)
export {
	generateLocalEmbedding,
	generateLocalEmbeddings,
	preloadLocalModel,
} from "./embeddings/index.js";

// ============================================================================
// Extraction
// ============================================================================

export {
	type ArabicQuote,
	cleanOpenITIText,
	extractArabicQuotes,
	extractNorseQuotes,
	extractQuotes,
	type NorseQuote,
	parseOpenITIUri,
	type Quote,
	saveArabicExtractionResult,
	saveExtractionResult,
	saveNorseExtractionResult,
} from "./extraction/index.js";

// ============================================================================
// Search
// ============================================================================

export {
	type FormattedQuoteWithId,
	findQuotesByFilter,
	findQuotesLocal,
	getCategories,
	getInventory,
	searchQuotesHybrid,
	searchQuotesText,
} from "./search.js";

// ============================================================================
// Books (RAG)
// ============================================================================

export {
	backfillPassageEmbeddings,
	cleanOrphanEmbeddings,
	closeBookDatabase,
	deleteBook,
	getBook,
	getBookInventory,
	getBookStats,
	getPassageContext,
	importBook,
	importBooksFromFile,
	initBookDatabase,
	type PassageWithScore,
	searchBookPassages,
	searchBooks,
	summarizeAllUnsummarized,
	summarizeExistingBook,
} from "./books/index.js";

// ============================================================================
// Quran
// ============================================================================

export {
	cleanVerseText,
	closeQuranDatabase,
	deleteAllVerseEmbeddings,
	getAllVerses,
	getBernstromRange,
	getParseStats,
	getQuranStats,
	getVerse,
	initQuranDatabase,
	insertVerse,
	insertVerseEmbedding,
	parseQuranText,
	resolveSurahNumber,
	type StoredVerse,
	searchVerses,
	searchVersesSemantic,
	type VerseWithScore,
} from "./quran/index.js";

// ============================================================================
// Models
// ============================================================================

export {
	getModelId,
	MODEL_MAP,
	type ModelId,
	type ModelTier,
} from "./models.js";

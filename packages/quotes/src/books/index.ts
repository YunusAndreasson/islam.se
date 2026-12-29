/**
 * Book RAG (Retrieval Augmented Generation) system
 */

// Database
export {
	cleanOrphanEmbeddings,
	closeBookDatabase,
	deleteBook,
	getBook,
	getBookStats,
	initBookDatabase,
	type PassageWithScore,
} from "./database.js";

// Import
export {
	backfillPassageEmbeddings,
	importBook,
	importBooksFromFile,
	summarizeAllUnsummarized,
	summarizeExistingBook,
} from "./importer.js";

// Page references for stored passages
export { getPassageContext } from "./lookup.js";

// Search
export {
	getBookInventory,
	searchBookPassages,
	searchBooks,
} from "./search.js";

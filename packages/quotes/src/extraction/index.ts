/**
 * Quote extraction modules for different languages
 */

// Arabic extraction
export {
	type ArabicQuote,
	cleanOpenITIText,
	extractArabicQuotes,
	parseOpenITIUri,
	saveArabicExtractionResult,
} from "./arabic.js";
// Norse extraction
export {
	extractNorseQuotes,
	type NorseQuote,
	saveNorseExtractionResult,
} from "./norse.js";
// Swedish extraction
export {
	extractQuotes,
	type Quote,
	saveExtractionResult,
} from "./swedish.js";

// Homepage engravings, in light and dark pairs.
import appenLjus from "../assets/ritningar/appen.webp";
import appenMork from "../assets/ritningar/appen-mork.webp";
import barometernBredLjus from "../assets/ritningar/barometern-bred.webp";
import barometernBredMork from "../assets/ritningar/barometern-bred-mork.webp";
import bokenLjus from "../assets/ritningar/boken.webp";
import bokenMork from "../assets/ritningar/boken-mork.webp";
import grundenLjus from "../assets/ritningar/grunden.webp";
import grundenMork from "../assets/ritningar/grunden-mork.webp";
import poddenLjus from "../assets/ritningar/podden.webp";
import poddenMork from "../assets/ritningar/podden-mork.webp";
import skarmenLjus from "../assets/ritningar/skarmen.webp";
import skarmenMork from "../assets/ritningar/skarmen-mork.webp";

export interface RitningPar {
	ljus: ImageMetadata;
	mork: ImageMetadata;
}

export const RITNINGAR = {
	/** Headphones on an open book on a table's corner, its ribbon in brass — the podcast. */
	podden: { ljus: poddenLjus, mork: poddenMork },
	/** A phone showing the app: the map of Scandinavia with the day's arc in brass, the prayer
	 *  list under it, the screen a calm engraved mid-tone (near-black, it outweighed the band). */
	appen: { ljus: appenLjus, mork: appenMork },
	/** The collected essays: one bound volume lying closed on the loose sheets it gathered,
	 *  one band on its spine in brass — the front page's close (BookPod), in the podcast drawing's
	 *  10rem column, so the page ends on the kind of object it opened with. */
	boken: { ljus: bokenLjus, mork: bokenMork },
	/** A television on the wall of a Swedish mosque's plain entrance hall, a shoe shelf under
	 *  it, a winter coat on its hook beside it; the screen dark, its list of the day's prayers
	 *  suggested by rows, the current row in brass — Moskéskärm, beside the book in the front page's
	 *  closing band (SkarmPromo), in the same 10rem column. */
	skarmen: { ljus: skarmenLjus, mork: skarmenMork },
	/** An open laptop with a conversation on its screen, a small round barometer standing
	 *  beside it, the needle alone in brass — AI-barometern: the models' answers, measured.
	 *  Wide, for the hub's opening and, under its words, the front page's room. Replaced the
	 *  banjo barometer on a plank wall beside a rainy window (2026-11-21). */
	barometernBred: { ljus: barometernBredLjus, mork: barometernBredMork },
	/** The compact Quran stand used on the homepage. */
	grunden: { ljus: grundenLjus, mork: grundenMork },
} satisfies Record<string, RitningPar>;

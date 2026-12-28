// The front page's drawings, in light and dark pairs (crayon lithographs, 2026-12-19).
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
	/** A clothbound book standing like a head, wearing a pair of headphones, its ribbon
	 *  trailing on the ground; the headband comes back in the cast shadow. The cover is
	 *  brass. The podcast: the essays, read aloud. */
	podden: { ljus: poddenLjus, mork: poddenMork },
	/** A phone standing where a sundial's gnomon would, throwing its shadow across the
	 *  hours; on its screen a horizon and the sun's arc. The dial plate is brass. The app:
	 *  prayer times follow the sun. */
	appen: { ljus: appenLjus, mork: appenMork },
	/** Loose sheets falling in one curve into an open binding, its cover brass. The
	 *  collected essays (BookPod), in the closing band's shared 10rem box. */
	boken: { ljus: bokenLjus, mork: bokenMork },
	/** A wall screen with five bars, the current one brass, over the shoes of the people
	 *  inside: winter boots in a puddle of melted snow, trainers, a child's boot toppled
	 *  over. Moskéskärm (SkarmPromo), beside the book in the closing band. */
	skarmen: { ljus: skarmenLjus, mork: skarmenMork },
	/** A speech bubble standing as a dial: four needles agree and the fifth, in brass,
	 *  points the other way. AI-barometern: five models, measured on one scale. Wide, under
	 *  the words of the front page's room. */
	barometernBred: { ljus: barometernBredLjus, mork: barometernBredMork },
	/** The open Quran on its folding stand, its shadow lying across a patch of sunlight
	 *  from a lattice window that is not shown; the patch of eight-pointed stars is brass.
	 *  Grunden, on the front page. */
	grunden: { ljus: grundenLjus, mork: grundenMork },
} satisfies Record<string, RitningPar>;

/** Dates worth writing towards, computed: nothing here is looked up or guessed by a model. */

const HIJRI: Record<string, string> = {
	"1-1": "Islamic new year",
	"1-10": "ʿĀshūrāʾ",
	"9-1": "Ramadan begins",
	"9-21": "The last ten nights of Ramadan begin",
	"10-1": "Eid al-fitr",
	"12-1": "The first ten days of Dhū al-ḥijja begin",
	"12-9": "The day of ʿArafa",
	"12-10": "Eid al-adha",
};

/** Swedish days with a fixed date. */
const SWEDISH: Record<string, string> = {
	"1-6": "Epiphany (trettondagen)",
	"1-27": "Holocaust Remembrance Day",
	"2-6": "Sami national day",
	"3-8": "International Women's Day",
	"4-30": "Valborg",
	"5-1": "First of May",
	"6-6": "Sweden's national day",
	"10-24": "United Nations Day",
	"11-6": "Gustav Adolf Day",
	"11-20": "Universal Children's Day",
	"12-10": "Nobel Day",
	"12-13": "Lucia",
	"12-24": "Christmas Eve",
};

const hijri = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", {
	timeZone: "UTC",
	day: "numeric",
	month: "numeric",
	year: "numeric",
});

export interface ComingDate {
	date: string;
	what: string;
	/** The Umm al-Qura calendar can differ a day from a sighting. */
	hijri: string;
}

export function comingDates(from: number, days = 75): ComingDate[] {
	const start = Math.floor(from / 86_400_000) * 86_400_000;
	const out: ComingDate[] = [];
	for (let i = 7; i <= days; i++) {
		const day = new Date(start + i * 86_400_000);
		const part = Object.fromEntries(hijri.formatToParts(day).map((p) => [p.type, p.value]));
		const label = `${part.day}/${part.month} ${part.year}`;
		const date = day.toISOString().slice(0, 10);
		const islamic = HIJRI[`${part.month}-${part.day}`];
		const swedish = SWEDISH[`${day.getUTCMonth() + 1}-${day.getUTCDate()}`];
		if (islamic) out.push({ date, what: `${islamic}, by the Umm al-Qura calendar`, hijri: label });
		if (swedish) out.push({ date, what: swedish, hijri: label });
	}
	return out;
}

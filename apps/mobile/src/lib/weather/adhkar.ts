// What the Prophet ﷺ and his companions said when the weather turned.
//
// ⚠️ EDITORIAL CONTENT. Three texts, each with the collection it is in and who is reported
// to have said it. Do not add a text here without its source and its attribution, and do
// not reword a translation without the owner's sign-off.
//
// Checked 2026-12-18 against the sunnah.com-derived corpus (fawazahmed0/hadith-api):
//   • Wind: letter for letter Ṣaḥīḥ Muslim 899 (the second narration under that number).
//   • Rain: al-Bukhārī 1032 reads «صَيِّبًا نَافِعًا» there; the «اللَّهُمَّ» before it is the
//     reading of other transmissions of the Ṣaḥīḥ (and of Ḥiṣn al-Muslim, which cites it so).
//     It is kept, and it is an open point for the owner.
//   • Thunder: a COMPANION's words, not a hadith of the Prophet ﷺ — presenting them as his is
//     the mistake most apps make with this one. Mālik's Muwaṭṭaʾ (56:26) has them from ʿĀmir
//     ibn ʿAbdillāh ibn az-Zubayr; al-Adab al-mufrad has ʿĀmir reporting them from his father
//     ʿAbdullāh, which is the attribution given. The Adab number was NOT in the corpus checked.
import { phenomena, type Weather } from './forecast';

export type Dhikr = {
  key: 'rain' | 'wind' | 'thunder';
  /** When it is said, as the row's heading. */
  occasion: string;
  arabic: string;
  transliteration: string;
  swedish: string;
  /** Who said it, as a clause the source line opens with. */
  attribution: string;
  source: string;
};

const RAIN: Dhikr = {
  key: 'rain',
  occasion: 'När det regnar',
  arabic: 'اللَّهُمَّ صَيِّبًا نَافِعًا',
  transliteration: 'Allāhumma ṣayyiban nāfiʿan',
  swedish: 'Å Allah, låt det bli ett regn till nytta.',
  attribution: 'Profeten ﷺ, återberättat av ʿĀʾisha',
  source: 'Ṣaḥīḥ al-Bukhārī 1032',
};

const WIND: Dhikr = {
  key: 'wind',
  occasion: 'När det blåser hårt',
  arabic: 'اللَّهُمَّ إِنِّي أَسْأَلُكَ خَيْرَهَا وَخَيْرَ مَا فِيهَا وَخَيْرَ مَا أُرْسِلَتْ بِهِ، وَأَعُوذُ بِكَ مِنْ شَرِّهَا وَشَرِّ مَا فِيهَا وَشَرِّ مَا أُرْسِلَتْ بِهِ',
  transliteration: 'Allāhumma innī asʾaluka khayrahā wa khayra mā fīhā wa khayra mā ursilat bih, wa aʿūdhu bika min sharrihā wa sharri mā fīhā wa sharri mā ursilat bih',
  swedish: 'Å Allah, jag ber Dig om det goda i den, det goda den bär och det goda den har sänts med. Jag söker skydd hos Dig mot det onda i den, det onda den bär och det onda den har sänts med.',
  attribution: 'Profeten ﷺ, återberättat av ʿĀʾisha',
  source: 'Ṣaḥīḥ Muslim 899',
};

const THUNDER: Dhikr = {
  key: 'thunder',
  occasion: 'När åskan hörs',
  arabic: 'سُبْحَانَ الَّذِي يُسَبِّحُ الرَّعْدُ بِحَمْدِهِ وَالْمَلَائِكَةُ مِنْ خِيفَتِهِ',
  transliteration: 'Subḥāna lladhī yusabbiḥu r-raʿdu bi-ḥamdihi wa l-malāʾikatu min khīfatih',
  swedish: 'Fri från varje brist är Han som åskan lovprisar, och änglarna av fruktan för Honom.',
  attribution: 'Följeslagaren ʿAbdullāh ibn az-Zubayr',
  source: 'al-Adab al-mufrad 723 · al-Muwaṭṭaʾ 56:26',
};

/** Wind the forecast itself would call hard: SMHI's "hård vind" begins at 14 m/s. */
const HARD_GUST = 14;
const HARD_WIND = 10;

/**
 * The one text that belongs to the weather right now, or nothing.
 *
 * Thunder first, because it is the rarest and the one a reader is least likely to know;
 * then wind; then rain. Snow has no text of its own in the collections, and is not given
 * the rain's.
 */
export function dhikrFor(weather: Weather | undefined): Dhikr | undefined {
  if (!weather) return;
  const p = phenomena(weather.code);
  if (p.thunder) return THUNDER;
  if ((weather.gust ?? 0) >= HARD_GUST || (weather.wind ?? 0) >= HARD_WIND) return WIND;
  if (p.falling === 'rain') return RAIN;
  return undefined;
}

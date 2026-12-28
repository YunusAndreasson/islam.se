// The selectable options for every prayer-time setting, plus small helpers that
// reverse-look-up the *current* value's label for a collapsed group's summary line.
// Extracted from the settings screen so the screen file stays thin and either an
// inline control or (later) a sub-screen can share one source of truth.

import { PRAYER_LABELS } from '@/lib/prayer-times';
import { alertsPerDay, HAS_ADHAN_SOUND, NOTIFY_PRAYERS } from '@/lib/notifications';
import type {
  CalculationMethodKey,
  HighLatitudeRuleKey,
  Madhab,
  NotificationSettings,
  NotificationSoundKey,
  PerPrayerSlot,
  PolarCircleResolutionKey,
  PrayerSettings,
  Rounding,
  Shafaq,
  ThemePreference,
} from './types';
import { DEFAULT_SETTINGS } from './types';

export interface MenuOption<T extends string> {
  value: T;
  label: string;
  description?: string;
}

// Sweden-first and Sweden-only by intent: a Swedish-Muslim user is realistically
// served by one of Diyanet / MWL / Umm al-Qura / Egyptian / Moonsighting / ISNA.
// Region-specific presets (Karachi, Dubai, Qatar, Kuwait, Singapore, Tehran) are
// NOT shown — they are noise in a Sweden-focused list this important. They remain
// in CalculationMethodKey for back-compat: a user with an older saved value still
// computes correctly via adhan; they just can't re-pick that method from the picker.
//
// Which row is the default is NOT said here: ChoiceRow's `standard` marker says it, fed
// from DEFAULT_SETTINGS. The first two rows share their angles, so their descriptions
// carry the one thing that tells them apart — Diyanet's temkin, the fixed safety minutes
// adhan adds to its sunrise (−7), Dhuhr (+5), ʿAṣr (+4) and Maghrib (+7). They used to
// read "Fajr 18°, Isha 17° · appens standard" and "Fajr 18°, Isha 17° · vanlig i
// bönetidstjänster": two identical rows, the second of which sounded like the standard.
// MWL says "utan Diyanets marginal", not "utan säkerhetsmarginal": adhan still gives MWL
// (like Egyptian) +1 min on Dhuhr, so "no margin at all" would be false.
export const METHOD_OPTIONS: readonly MenuOption<CalculationMethodKey>[] = [
  {
    value: 'Turkey',
    label: 'Turkiet (Diyanet)',
    description: 'Fajr 18°, ʿIshāʾ 17° · några minuters säkerhetsmarginal',
  },
  {
    value: 'MuslimWorldLeague',
    label: 'Muslim World League',
    description: 'Fajr 18°, ʿIshāʾ 17° · utan Diyanets marginal',
  },
  { value: 'UmmAlQura', label: 'Umm al-Qura (Mecka)', description: 'Fajr 18,5°, ʿIshāʾ 90 min efter Maghrib' },
  { value: 'Egyptian', label: 'Egypten', description: 'Fajr 19,5°, ʿIshāʾ 17,5°' },
  {
    value: 'MoonsightingCommittee',
    label: 'Moonsighting Committee',
    description: 'Fajr 18°, ʿIshāʾ 18° (shafaq)',
  },
  { value: 'NorthAmerica', label: 'Nordamerika (ISNA)', description: 'Fajr 15°, ʿIshāʾ 15°' },
];

// Named by school, both of them. The first row used to be LABELLED "Standard", which on
// the same screen as the method list's "Standard" tag made the word mean two things — and
// cast one of the four madhabs as the deviation from a norm rather than as a school.
export const MADHAB_OPTIONS: readonly MenuOption<Madhab>[] = [
  { value: 'shafi', label: 'Shafiʿi, Maliki, Hanbali', description: 'Tidigare ʿAṣr' },
  { value: 'hanafi', label: 'Hanafi', description: 'Senare ʿAṣr' },
];

export const HIGHLAT_OPTIONS: readonly MenuOption<HighLatitudeRuleKey>[] = [
  // Beräkning adds which rule this picks for the reader's own place (autoRule).
  { value: 'auto', label: 'Automatiskt' },
  { value: 'middleOfTheNight', label: 'Nattens mitt' },
  { value: 'seventhOfTheNight', label: 'En sjundedel av natten' },
  { value: 'twilightAngle', label: 'Skymningsvinkel' },
];

export const POLAR_OPTIONS: readonly MenuOption<PolarCircleResolutionKey>[] = [
  { value: 'aqrabBalad', label: 'Närmaste lämpliga plats', description: 'Aqrab al-balad' },
  { value: 'aqrabYaum', label: 'Närmaste lämpliga dag', description: 'Aqrab al-yawm' },
  { value: 'unresolved', label: 'Ingen tid', description: 'Visa ingen tid när den inte kan beräknas' },
];

export const SHAFAQ_OPTIONS: readonly MenuOption<Shafaq>[] = [
  { value: 'general', label: 'Allmän', description: 'Röd och vit skymning' },
  { value: 'ahmer', label: 'Aḥmar (röd)', description: 'Tidigare ʿIshāʾ' },
  { value: 'abyad', label: 'Abyaḍ (vit)', description: 'Senare ʿIshāʾ' },
];

export const ROUNDING_OPTIONS: readonly MenuOption<Rounding>[] = [
  { value: 'nearest', label: 'Närmaste minut' },
  { value: 'up', label: 'Uppåt' },
  // The app never renders seconds, so adhan's Rounding.None is not "unrounded" on screen —
  // dropping the seconds field IS a floor. Labelling it "Ingen" invited a user who wanted
  // the exact time to pick the one option that shows every prayer up to a minute EARLY,
  // Maghrib included, which is the direction that matters when it ends a fast. Named for
  // what the user sees; the persisted VALUE stays 'none', so this is copy, not a migration.
  { value: 'none', label: 'Nedåt', description: 'Alltid till föregående hela minut' },
];

// Theme override. 'System' is first + recommended — the Apple Maps default,
// following the OS Display setting. The locked options are quiet escape hatches
// for users who keep their phone on the other mode (a dark-phone reader who
// still wants the warm parchment basemap for the daytime map, or vice versa).
export const THEME_OPTIONS: readonly MenuOption<ThemePreference>[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Ljust' },
  { value: 'dark', label: 'Mörkt' },
];

// The non-breaking space (U+00A0) the app's unit labels use, so a numeral can never wrap
// away from its unit. Named here because these labels are assembled from fragments;
// elsewhere the character is written inline (see the literal NBSPs the notification tests
// assert on).
const NBSP = ' ';

/** U+2212, the minus sign Swedish typography asks for: a hyphen is lower and shorter than the plus. */
const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}`;

/** Stepper display formatters: "+5 min" / "−3 min", "+1 dag" / "−2 dagar". */
export const signedMinutes = (v: number) => `${signed(v)}${NBSP}min`;
export const signedDayOffset = signed;
export const signedDays = (v: number) => `${signed(v)}${NBSP}${Math.abs(v) === 1 ? 'dag' : 'dagar'}`;

// --- Notification alerts: sounds, lead times, and the bulk ("gäller alla") helpers. ---

/** The sound choices, mirroring the METHOD_OPTIONS pattern: the TYPE carries every key
 *  ever offered, this list only the ones THIS BUILD can play. "Adhan" appears solely
 *  when an audio file is bundled — which needs an `eas build`, not an OTA update. */
export const SOUND_OPTIONS: readonly MenuOption<NotificationSoundKey>[] = [
  {
    value: 'default',
    label: 'Standardljud',
    description: 'Samma ton som dina andra notiser',
  },
  { value: 'silent', label: 'Tyst', description: 'Visas utan ljud' },
  ...(HAS_ADHAN_SOUND
    ? [{ value: 'adhan' as const, label: 'Adhan', description: 'Ett kort böneutrop' }]
    : []),
];

/** Stepper formatter for a prayer's heads-up. */
export const leadLabel = (v: number): string =>
  v === 0 ? 'Vid bönetid' : `${v}${NBSP}min innan`;

/** Same, for the Fajr-window marker — "vid bönetid" would be wrong there, since the
 *  sunrise slot marks a window CLOSING rather than a prayer beginning. */
export const sunriseLeadLabel = (v: number): string =>
  v === 0 ? 'Vid soluppgången' : `${v}${NBSP}min innan`;

/** The heads-up values worth offering.
 *
 *  This was a −/+ stepper over 0–60 in steps of five: thirteen taps from one end to the
 *  other, on a screen that shows the control up to eight times. Nobody sets a
 *  twenty-three-minute warning for Maghrib; the range was a range because a stepper needs
 *  one, not because the values in the middle were wanted. As a list it also gains the
 *  honest MIXED state for free — the bulk control passes `null` and no row is checked,
 *  the same way the sound picker beside it already works. */
export const LEAD_CHOICES = [0, 5, 10, 15, 30] as const;

/** The lead list for a given current value.
 *
 *  ⚠️ CARRIES `current` WHEN IT IS NOT ONE OF THE FIVE. The stepper allowed every
 *  multiple of five up to 60 and `sanitizeSettings` still accepts 0–60, so installs exist
 *  sitting on 20, 25, 45 or 60. Dropping them to a fixed list would show those readers a
 *  group with nothing checked and silently rewrite their choice on the first tap. The
 *  saved value keeps its row until they pick another. */
export const leadOptions = (current: number): readonly MenuOption<string>[] => {
  const minutes: number[] = [...LEAD_CHOICES];
  if (!minutes.includes(current)) minutes.push(current);
  minutes.sort((a, b) => a - b);
  return minutes.map((m) => ({ value: String(m), label: leadLabel(m) }));
};

/** The same, for the Fajr-window marker, whose zero means "at sunrise" rather than
 *  "at the prayer time". */
export const sunriseLeadOptions = (current: number): readonly MenuOption<string>[] =>
  leadOptions(current).map((o) =>
    o.value === '0' ? { ...o, label: sunriseLeadLabel(0) } : o,
  );

export const soundLabel = (key: NotificationSoundKey): string =>
  SOUND_OPTIONS.find((o) => o.value === key)?.label ?? 'Standardljud';

/** Do the five obligatory prayers disagree about their heads-up? Drives the bulk
 *  stepper's "Blandat" display. Sunrise is excluded — it is the Fajr-window marker with
 *  its own control, and its different default would otherwise read as "mixed" always. */
export const mixedPrayerLead = (n: NotificationSettings): boolean =>
  new Set(NOTIFY_PRAYERS.map((k) => n.lead[k])).size > 1;

/** The value a bulk stepper should show: the shared lead, or — when they disagree — the
 *  lowest, so stepping from it still moves every prayer somewhere sensible. */
export const commonPrayerLead = (n: NotificationSettings): number =>
  Math.min(...NOTIFY_PRAYERS.map((k) => n.lead[k]));

/** Write one heads-up across all five prayers, leaving the sunrise marker's own lead
 *  alone (it is configured separately, under "Fajr-tiden slutar"). */
export const setAllPrayerLeads = (
  lead: PerPrayerSlot<number>,
  minutes: number,
): PerPrayerSlot<number> => {
  const next = { ...lead };
  for (const key of NOTIFY_PRAYERS) next[key] = minutes;
  return next;
};

/** Apply to the same five prayers as the bulk lead control; preserve sunrise. */
export const setAllSounds = (
  sound: PerPrayerSlot<NotificationSoundKey>,
  value: NotificationSoundKey,
): PerPrayerSlot<NotificationSoundKey> => {
  const next = { ...sound };
  for (const key of NOTIFY_PRAYERS) next[key] = value;
  return next;
};

/** The common sound across the five prayers, or null when they disagree. */
export const commonSound = (n: NotificationSettings): NotificationSoundKey | null => {
  const all = new Set(NOTIFY_PRAYERS.map((key) => n.sound[key]));
  return all.size === 1 ? ([...all][0] as NotificationSoundKey) : null;
};

/** The Inställningar → Påminnelser row's value. Recognition over recall: how many
 *  prayers, and how early — the two facts a user checks at a glance. */
export const notificationSummary = (s: PrayerSettings): string => {
  const n = s.notifications;
  const active = NOTIFY_PRAYERS.filter((k) => n.prayers[k]);
  if (n.fajrWindowEnd || n.lastThird) {
    const count = alertsPerDay(n);
    if (count === 1) return n.lastThird ? 'Nattens sista tredjedel' : 'Fajr-tidens slut';
    return `${count} påminnelser`;
  }
  const first = active[0];
  if (!first) return 'Inga valda';
  const prayers = active.length === 1 ? PRAYER_LABELS[first]
    : active.length === NOTIFY_PRAYERS.length ? 'Alla böner' : `${active.length} av ${NOTIFY_PRAYERS.length} böner`;
  const lead = active.every((k) => n.lead[k] === n.lead[first])
    ? leadLabel(n.lead[first]).toLowerCase() : 'blandade tider';
  return `${prayers} · ${lead}`;
};

// --- Summary helpers: the current value's label, for a collapsed group's header. ---

const labelOf = <T extends string>(options: readonly MenuOption<T>[], value: T): string =>
  options.find((o) => o.value === value)?.label ?? '';

export const methodLabel = (s: PrayerSettings): string =>
  labelOf(METHOD_OPTIONS, s.calculationMethod);

export const madhabLabel = (s: PrayerSettings): string => labelOf(MADHAB_OPTIONS, s.madhab);

// The method always, then every OTHER Beräkning control that is off its default, in the
// screen's own order — so the row can never read like a fresh install while the times
// are not a fresh install's. The madhab joined the "only when changed" rule once its
// default row stopped being labelled "Standard": "Turkiet (Diyanet) · Shafiʿi, Maliki,
// Hanbali" is a long way to say "nothing changed", while "· Hanafi" is exactly the fact a
// Hanafi reader checks for. Shafaq counts only under Moonsighting Committee, the one method
// it affects (the screen hides it otherwise). A bare "Uppåt" or "Närmaste lämpliga dag"
// says nothing out of context, so those two carry their section's name.
export const calculationSummary = (s: PrayerSettings): string => {
  const method = methodLabel(s) || s.calculationMethod;
  const parts = [method];
  if (s.madhab !== DEFAULT_SETTINGS.madhab) parts.push(madhabLabel(s));
  if (s.highLatitudeRule !== DEFAULT_SETTINGS.highLatitudeRule) {
    parts.push(labelOf(HIGHLAT_OPTIONS, s.highLatitudeRule));
  }
  if (s.polarCircleResolution !== DEFAULT_SETTINGS.polarCircleResolution) {
    parts.push(`Polcirkeln: ${labelOf(POLAR_OPTIONS, s.polarCircleResolution).toLowerCase()}`);
  }
  if (s.calculationMethod === 'MoonsightingCommittee' && s.shafaq !== DEFAULT_SETTINGS.shafaq) {
    parts.push(`Shafaq ${labelOf(SHAFAQ_OPTIONS, s.shafaq).toLowerCase()}`);
  }
  if (s.rounding !== DEFAULT_SETTINGS.rounding) {
    parts.push(`Avrundning ${labelOf(ROUNDING_OPTIONS, s.rounding).toLowerCase()}`);
  }
  const adjusted = Object.values(s.adjustments).filter((m) => m !== 0).length;
  if (adjusted > 0) parts.push(adjusted === 1 ? '1 justerad tid' : `${adjusted} justerade tider`);
  return parts.filter(Boolean).join(' · ');
};

export const MAP_LAYERS = [
  { key: 'showMosques', label: 'Moskéer' },
  { key: 'showBurialGrounds', label: 'Gravkvarter' },
  { key: 'showQibla', label: 'Qiblalinje' },
  { key: 'showMoon', label: 'Månen' },
  { key: 'showWeather', label: 'Väder' },
] as const;

export function mapSummary(settings: PrayerSettings): string {
  const count = MAP_LAYERS.filter(({ key }) => settings[key]).length;
  if (!count) return 'Ingen';
  return count === MAP_LAYERS.length ? 'Alla' : `${count} av ${MAP_LAYERS.length}`;
}

export function compactCalculationSummary(settings: PrayerSettings): string {
  const method = methodLabel(settings) || settings.calculationMethod;
  if (calculationSummary(settings) === method) return method;
  const name = settings.calculationMethod === 'Turkey' ? 'Diyanet' : method;
  return `${name} · Anpassad`;
}

/** The "Tider och ljud" row's value: the saved time and sound, as its label promises. */
export function reminderTimeAndSound(settings: PrayerSettings): string {
  const n = settings.notifications;
  if (!n.enabled) return 'Av';
  const active = NOTIFY_PRAYERS.filter(k => n.prayers[k]);
  const first = active[0];
  if (!first) return notificationSummary(settings);
  const time = active.every(k => n.lead[k] === n.lead[first]) ? leadLabel(n.lead[first]) : 'Blandade tider';
  const sound = active.every(k => n.sound[k] === n.sound[first]) ? soundLabel(n.sound[first]) : 'Blandade ljud';
  return `${time} · ${sound}`;
}

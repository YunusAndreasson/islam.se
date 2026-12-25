// What an alert SAYS — the Swedish copy for each slot, apart from when and whether it is
// scheduled (./notifications). Pure, so the copy contract is testable without the scheduler,
// and shared with the prayer Live Activity, whose stale view must read exactly like the
// alert that arrives at the same moment.
import type { PrayerTimes } from 'adhan';

import { UNNAMED_PLACE } from './location/resolve';
import { activeFajrEnd, placeInSentence } from './prayer-summary';
import { formatTime, PRAYER_LABELS, type PrayerKey, selectNextPrayer } from './prayer-times';
import type { ObligatoryPrayerKey } from './settings/types';

/** Increase when the notification text contract changes, including changes to formatting.
 *  Not for {@link inTown}, {@link whatFollows} and {@link LAST_REMINDER}: see planPrayerRequest. */
export const NOTIFICATION_TEXT_VERSION: number = 1;

/** What precedes a prayer's name the moment it begins. The widget sets it on a line of its own. */
export const ARRIVAL_LABEL = 'Dags för';

/**
 * Title + body for one alert. Extracted as a pure function so the Swedish copy contract
 * is testable without running the scheduler. NBSP (fast mellanslag) between the numeral
 * and "min" so the unit can never wrap away from its number in a narrow banner.
 */
export function alertContent(
  key: PrayerKey,
  at: Date,
  lead: number,
): { title: string; body: string } {
  if (key === 'sunrise') {
    return {
      title: lead > 0 ? `Fajr-tiden slutar om ${lead} min` : 'Fajr-tiden är slut',
      body: `Soluppgång ${formatTime(at)}`,
    };
  }
  const label = PRAYER_LABELS[key];
  return {
    // Lead with the glanceable answer in the bold title — which prayer, how soon — and
    // demote the exact clock time to the lighter body as the durable fact.
    title: lead > 0 ? `${label} om ${lead} min` : `${ARRIVAL_LABEL} ${label}`,
    body: `Klockan ${formatTime(at)}`,
  };
}

/**
 * The night's-last-third alert. A function of its own rather than a branch in
 * {@link alertContent} because it is not keyed by a PrayerKey and takes no lead — it fires
 * exactly when the last third begins. The Swedish name carries it: the transliteration
 * that heads the dock row is the wrong register for a lock screen at one in the morning.
 */
export function nightAlertContent(at: Date): { title: string; body: string } {
  return {
    title: 'Nattens sista tredjedel',
    body: `Klockan ${formatTime(at)}`,
  };
}

/**
 * The town an alert's time belongs to, added after that time: »Klockan 16:20 i Umeå«. The
 * reminders are set in advance, so a reader who has travelled since is still reminded by the
 * old town's times, and nothing else on the lock screen says so. Empty where no Swedish town
 * is near enough to name.
 */
export function inTown(label: string): string {
  return label === UNNAMED_PLACE ? '' : ' ' + placeInSentence(label).at;
}

/** The timetable a prayer belongs to, between the day before and the day after. */
export type Days = [PrayerTimes, PrayerTimes, PrayerTimes];

/**
 * What comes after a prayer, added to the body of its alert: »därefter ʿAṣr 12:47«, or for
 * Fajr when it ends. In December Ẓuhr and ʿAṣr are under an hour apart, and whether it can
 * wait is the question the reader has. The words are the widget's. Null when nothing follows
 * that has a time.
 */
export function whatFollows(key: ObligatoryPrayerKey, at: Date, days: Days): string | null {
  const next = selectNextPrayer(days[1], days[2], at.getTime() + 1, days[0]);
  const fajrEnd = activeFajrEnd(at.getTime(), days);
  if (fajrEnd && (!next || fajrEnd.at < next.at)) {
    const time = formatTime(new Date(fajrEnd.at));
    return key === 'fajr' ? `slutar ${time}` : `därefter slutar Fajr ${time}`;
  }
  return next && next.key !== key ? `därefter ${PRAYER_LABELS[next.key]} ${formatTime(new Date(next.at))}` : null;
}

/** Closes the body of the last reminder the phone is holding. A reader who relies on the
 *  reminders may never open the app, and without this they would simply stop. */
export const LAST_REMINDER = 'Det här är den sista inställda påminnelsen. Öppna appen så kommer fler.';

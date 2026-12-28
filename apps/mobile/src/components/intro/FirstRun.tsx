// The first run: four beats on the live map, in one surface.
//
//   place      choose a town, or use the phone's position
//   line       watch the next prayer's line reach that town (the app's one idea, shown)
//   reminders  a notification when each prayer begins
//   widget     the time on the home screen
//
// This file is the sequence and nothing else. Each beat draws itself (./beats), the surface
// they share is FirstRunSurface, and the map belongs to the screen underneath
// (app/bonetider), which is told only which beat is showing and how much of itself is
// covered. What a beat DOES — settle on a place, ask the OS for a permission, verify a
// schedule — lives in the hooks beside this file, lifted unchanged from the single sheet
// this replaced.
//
// Rules the sequence keeps:
//   • One system question per beat, asked only by the reader's own tap, never repeated.
//   • Every beat can be passed. Only the place decides anything later: without one the run
//     ends on the labelled default and schedules nothing.
//   • Nothing is lost to an interruption. The beat is stored on every step
//     (lib/first-run-flow), a reminder choice survives the trip to the system's dialog
//     (lib/first-run), and a relaunch opens where the reader was.
//   • No summary and no congratulations. The last beat ends on the map the reader set up.
import { useRouter } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import { usePendingBack } from '@/components/nav/usePendingBack';
import { ANALYTICS_EVENTS, analytics } from '@/lib/analytics';
import { setReminderOrigin } from '@/lib/analytics/return-setup';
import {
  clearReminderDraft, firstReadingEventOnce, observeReadingVisit, type PrayerMask, readReminderDraft, reminderPlace,
  offeredPrayers,
  reminderSelection,
} from '@/lib/first-run';
import { type Beat, beatAfter, beatBefore, beatIndex, clearBeat, openingBeat, readBeat, saveBeat } from '@/lib/first-run-flow';
import { hapticSelection, hapticSuccess } from '@/lib/haptics';
import { useIntro } from '@/lib/intro-context';
import { useLocation } from '@/lib/location/context';
import { noteNotificationResolved, recordReminderDenial } from '@/lib/notification-hint';
import { readReminderAuthorization } from '@/lib/notifications';
import type { NextPrayer } from '@/lib/prayer-times';
import { useSettings } from '@/lib/settings/context';
import { methodLabel } from '@/lib/settings/options';
import { useWidgetPlaced } from '@/widget/useWidgetPlaced';

import { LineBeat } from './beats/LineBeat';
import { PlaceBeat } from './beats/PlaceBeat';
import { ReminderBeat } from './beats/ReminderBeat';
import { WidgetBeat } from './beats/WidgetBeat';
import { FirstRunSurface } from './FirstRunSurface';
import type { ArrivalRehearsal } from './useArrivalRehearsal';
import { useFirstRunPlace } from './useFirstRunPlace';

/** How long a reader whose place is still being fetched waits before being asked for one. */
const PLACE_PATIENCE_MS = 2000;

export function FirstRun({ active, now, todayStart, next, rehearsal, drawn, onBeat, onHeight, onDone }: {
  /** The map screen is the one in front. */
  active: boolean;
  /** The real now and the start of the real today. */
  now: number;
  todayStart: number;
  /** The reader's next prayer at their place. */
  next: NextPrayer | null;
  rehearsal: ArrivalRehearsal;
  /** The map is drawing that prayer's line. */
  drawn: boolean;
  /** The beat on screen, for the map underneath: which camera, which moment. */
  onBeat: (beat: Beat) => void;
  onHeight: (height: number) => void;
  /** The run is over; the map is the reader's. */
  onDone: () => void;
}) {
  const router = useRouter();
  const { coords, source, label, place: named, locationReady } = useLocation();
  const { settings, update, settingsReady } = useSettings();
  const { complete, status, replaying } = useIntro();
  const widgetPlaced = useWidgetPlaced();
  const personal = source !== 'default';
  const enabled = settings.notifications.enabled;

  // A reader with no place, and one who asked to see the introduction again, start at the
  // start. Anyone else was interrupted, and the stored beat says where. Which of the two a
  // reader is, is not known on the first render after a cold start: the stored place has not
  // been read yet and looks like none. Deciding then sent everyone who was interrupted back to
  // the first beat, so the choice waits until both the settings (a chosen town) and the
  // location (a kept fix) have been read.
  //
  // It does not wait for ever. A reader who chose GPS has no place until a new fix is
  // confirmed, and that can take seconds or never happen (permission given once, no signal).
  // After PLACE_PATIENCE_MS they get the place beat, as a guess: if the fix does arrive
  // before they have touched anything, the run goes on from the beat it was left on.
  const [beat, setBeat] = useState<Beat | null>(() => (replaying ? 'place' : null));
  const [guessed, setGuessed] = useState(false);
  const [waited, setWaited] = useState(false);
  const undecided = !beat && settingsReady && !personal;
  if (undecided && (locationReady || waited)) {
    setBeat('place');
    setGuessed(!locationReady);
  }
  useEffect(() => {
    if (!undecided) return;
    const timer = setTimeout(() => setWaited(true), PLACE_PATIENCE_MS);
    return () => clearTimeout(timer);
  }, [undecided]);
  const [searching, setSearching] = useState(false);
  const [declined, setDeclined] = useState(false);
  const [draft, setDraft] = useState<{ mask: PrayerMask | null; version: number }>({ mask: null, version: 0 });
  const [visit, setVisit] = useState<Awaited<ReturnType<typeof observeReadingVisit>>>(null);
  const settled = useRef(false);
  const occasion = visit === 'session_1' ? 'first_session' : 'later';
  if (enabled && declined) setDeclined(false);

  function go(to: Beat) {
    setSearching(false);
    setGuessed(false);
    setBeat(to);
    if (!replaying) saveBeat(to);
  }
  const place = useFirstRunPlace(() => go('line'));

  const resuming = personal && (!beat || (guessed && !searching));
  useEffect(() => {
    if (!resuming) return;
    let current = true;
    void readBeat().then(stored => {
      if (!current) return;
      setGuessed(false);
      setBeat(openingBeat(stored, true, false));
    });
    return () => { current = false; };
  }, [resuming]);
  // A fix that arrived while the app was away is a question about the place, wherever the
  // reader had got to. So is the town list, which that question can open from any beat.
  const shown: Beat | null = place.travelFix || searching ? 'place' : beat;
  const tellMap = useEffectEvent(onBeat);
  useEffect(() => { if (shown) tellMap(shown); }, [shown]);

  useEffect(() => {
    if (!active) return;
    let current = true;
    const heartbeat = () => void observeReadingVisit().then(value => { if (current) setVisit(value); });
    heartbeat();
    const timer = setInterval(heartbeat, 60_000);
    return () => { current = false; clearInterval(timer); };
  }, [active]);

  useEffect(() => {
    if (!active || !shown || !visit) return;
    void analytics.track(ANALYTICS_EVENTS.ONBOARDING_STEP_VIEWED, { step: shown, index: beatIndex(shown), replay: !!replaying });
  }, [active, shown, visit, replaying]);
  const reading = active && shown === 'line' && !!next && !!visit;
  useEffect(() => {
    if (!reading) return;
    void firstReadingEventOnce(personal ? 'personal' : 'default', () => {
      void analytics.track(ANALYTICS_EVENTS.FIRST_PRAYER_READING_VIEWED, { location_source: source });
    });
  }, [reading, personal, source]);

  // Back from the system's own question after the app was put away, or killed, with it up:
  // the choice is in the draft and the answer is with the OS. Apply the one to the other.
  const placeKey = reminderPlace(settings, coords, label);
  const restoreHandoff = useEffectEvent((answer: Awaited<ReturnType<typeof readReminderAuthorization>>, mask: PrayerMask) => {
    if (answer === 'granted' || answer === 'denied') {
      if (answer === 'granted') {
        void setReminderOrigin('first_reading');
        update(prev => ({ notifications: reminderSelection(prev.notifications, mask) }));
        void analytics.track(ANALYTICS_EVENTS.REMINDERS_TOGGLED, { enabled: true, source: 'first_reading' });
      } else {
        setDeclined(true);
        void recordReminderDenial();
        void clearReminderDraft();
      }
      void noteNotificationResolved();
    } else setDraft(old => ({ mask, version: old.version + 1 }));
  });
  const awaitingAnswer = settingsReady && personal && !enabled && !place.travelFix;
  useEffect(() => {
    if (!awaitingAnswer) return;
    let current = true;
    void readReminderDraft(placeKey).then(async mask => {
      if (!current || !mask) return;
      const answer = await readReminderAuthorization();
      if (current) restoreHandoff(answer, mask);
    });
    return () => { current = false; };
  }, [awaitingAnswer, placeKey]);

  function finish(outcome: 'completed' | 'skipped', at: Beat) {
    if (settled.current) return;
    settled.current = true;
    clearBeat();
    if (status === 'pending') {
      complete(outcome);
      void analytics.track(outcome === 'completed' ? ANALYTICS_EVENTS.INTRO_COMPLETED : ANALYTICS_EVENTS.INTRO_SKIPPED,
        { at_step: at, replay: !!replaying, location_source: source, reminders: enabled ? 'on' : 'off' });
    }
    if (outcome === 'completed') hapticSuccess();
    onDone();
  }
  async function leaveWithoutPlace() {
    if (await place.keepDefault()) finish(personal ? 'completed' : 'skipped', 'place');
  }
  function advance(from: Beat) {
    const to = beatAfter(from);
    if (to) go(to);
    else finish('completed', from);
  }
  function back() {
    if (searching) {
      setSearching(false);
      // The list was opened from the question about a fix, before any beat was decided.
      if (!beat) setBeat('place');
    } else if (place.travelFix) place.declineFix();
    else {
      const to = shown && beatBefore(shown);
      if (to) { hapticSelection(); go(to); }
    }
  }
  async function openMethod() {
    if (await place.persist(source === 'gps' ? 2 : 1)) router.navigate('/berakning');
  }

  const canGoBack = searching || (!!shown && shown !== 'place');
  usePendingBack(active && canGoBack, back);

  if (!shown) return null;
  const view = shown === 'place' ? (searching ? 'search' : place.travelFix ? 'travel' : 'place') : shown;
  // What the way past is called says what it does: the first one ends the introduction, the
  // others only decline an offer.
  const skip = shown === 'place' && !searching && !place.travelFix
    ? { label: 'Hoppa över', onPress: () => void leaveWithoutPlace() }
    : shown === 'reminders' && !enabled && !declined
      ? { label: 'Inte nu', onPress: () => advance('reminders') }
      : shown === 'widget' && !widgetPlaced
        ? { label: 'Inte nu', onPress: () => finish('completed', 'widget') }
        : undefined;

  return (
    <FirstRunSurface
      beat={shown}
      view={view}
      fill={searching}
      onBack={canGoBack ? back : undefined}
      skip={skip}
      onHeight={onHeight}
    >
      {shown === 'place' && (
        <PlaceBeat
          place={place}
          searching={searching}
          onSearch={open => { setSearching(open); if (open) place.claim(); }}
          current={personal ? label : null}
          onKeep={() => go('line')}
        />
      )}
      {shown === 'line' && (
        <LineBeat
          prayer={next}
          town={named ? label : null}
          rehearsal={rehearsal}
          drawn={drawn}
          now={now}
          todayStart={todayStart}
          method={settings.calculationMethod === 'Turkey' ? 'Diyanet' : methodLabel(settings)}
          note={place.error}
          onMethod={() => void openMethod()}
          onNext={() => advance('line')}
        />
      )}
      {shown === 'reminders' && (
        <ReminderBeat
          key={`${reminderPlace(settings)}:${draft.version}`}
          now={now}
          initial={draft.mask ?? offeredPrayers(settings.notifications)}
          onMask={mask => setDraft(old => ({ ...old, mask }))}
          placeKey={placeKey}
          declined={declined}
          occasion={occasion}
          onAnswer={answer => setDeclined(answer === 'denied')}
          onNext={() => advance('reminders')}
        />
      )}
      {shown === 'widget' && (
        <WidgetBeat now={now} placed={widgetPlaced} occasion={occasion} onDone={() => finish('completed', 'widget')} />
      )}
    </FirstRunSurface>
  );
}

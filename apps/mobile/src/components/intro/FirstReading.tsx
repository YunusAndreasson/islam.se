import { touchTarget } from '@/theme/touch';
import { useWidgetPlaced } from '@/widget/useWidgetPlaced';
import { getForegroundPermissionsAsync } from 'expo-location';
import { useRouter } from 'expo-router';
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AppState, I18nManager, type LayoutChangeEvent, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { GestureDetector, useExclusiveGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { usePendingBack } from '@/components/nav/usePendingBack';
import { PlacePicker } from '@/components/settings/PlacePicker';
import { Icon } from '@/components/ui/Icon';
import { ANALYTICS_EVENTS, analytics } from '@/lib/analytics';
import { notifyScheduleVerified, setReminderOrigin } from '@/lib/analytics/return-setup';
import { acceptedGpsForResume, clearReminderDraft, firstReadingEventOnce, reminderPlace, reminderSelection, observeReadingVisit, readReminderDraft, saveReminderDraft, type PrayerMask } from '@/lib/first-run';
import { formatGregorian, formatHijri } from '@/lib/hijri';
import { zonePrayerDate } from '@/lib/zone-time';
import { prayerCountdown, prayerDayLabel } from '@/lib/prayer-summary';
import { useDeviceClockRevision } from '@/lib/device-zone';
import { useIntro } from '@/lib/intro-context';
import { alarmKit } from '@/lib/fajr-alarm';
import { saveIntroStep } from '@/lib/intro';
import { MAX_PLACE_LABEL_DISTANCE_KM } from '@/lib/location/resolve';
import { useLocation, useLocationStatus } from '@/lib/location/context';
import { getExactAlarmState, readReminderAuthorization, type NextAlert, upcomingPrayerAlerts, verifyPrayerSchedule } from '@/lib/notifications';
import { noteNotificationResolved, recordReminderDenial } from '@/lib/notification-hint';
import { getPlaces, namedPlace, nearestPlace } from '@/lib/places/nearest';
import type { SwedishPlace } from '@/lib/places/data';
import { formatTime, PRAYER_LABELS, PRAYER_ORDER, type NextPrayer, type LatLng } from '@/lib/prayer-times';
import { useSettings } from '@/lib/settings/context';
import { methodLabel } from '@/lib/settings/options';
import { DEFAULT_SETTINGS } from '@/lib/settings/types';
import { openNotificationSettings, openExactAlarmSettings, openSystemSettings, openSystemSettingsLabel } from '@/lib/system-settings';
import { hapticGrab, hapticSelection, hapticSuccess, hapticWarning } from '@/lib/haptics';
import { SCRUB_RADIUS, SCRUB_SLOP, scrubGrabOffset, scrubTrackX, touchesThumb } from '@/lib/map/scrub-grab';
import { useDayStepper } from '@/lib/useDayStepper';
import { useHapticFeedback } from '@/lib/useHapticFeedback';
import { MAX_DAY_OFFSET, type SolarClock } from '@/lib/solar/useSolarClock';
import { mono, radius, space, type } from '@/theme/tokens';
import { useColors } from '@/theme/useColors';
import { useCardInsets, useReadingColumn } from '@/theme/window-layout';
import { WidgetGuide } from './WidgetGuide';
import { FirstRunButton } from './FirstRunButton';
import { dayWord, ReminderPreview } from './ReminderPreview';

type MeasuredRow = 'reading' | 'reminder' | 'widget';
type RowFrame = { y: number; height: number };
type Panel = 'city' | 'location' | 'travel' | 'preview' | 'widget' | null;

export function FirstReading({ comparison, opening, active, clock, next, times, tomorrow, onRead, onDismiss, onHeight, onLive, onModalChange }: {
  comparison?: { earlier: boolean; available: boolean; select: (earlier: boolean) => void };
  opening: boolean; active: boolean; clock: SolarClock; next: NextPrayer | null;
  times: Record<(typeof PRAYER_ORDER)[number], Date>; tomorrow: Date;
  onRead: () => void; onLive: () => void; onDismiss: () => void; onHeight: (height: number) => void;
  onModalChange?: (visible: boolean) => void;
}) {
  const router = useRouter();
  const stepDay = useDayStepper(clock);
  const beginFeedback = useHapticFeedback();
  function setTime(value: number, cue: () => void) {
    const next = Math.max(0, Math.min(1, value));
    if (!Number.isFinite(next) || next === clock.fraction) return;
    cue();
    clock.setFraction(next);
  }
  const c = useColors();
  const column = useReadingColumn();
  const inset = useSafeAreaInsets();
  const sheet = opening || !!comparison;
  const cardInsets = useCardInsets(sheet ? 0 : 12);
  const { height } = useWindowDimensions();
  const { coords, source, label } = useLocation();
  const { locating, refresh, confirmFirstRunGps, keepFirstRunFallback, resumedCandidate, dismissResumedCandidate } = useLocationStatus();
  const { settings, update, settingsReady } = useSettings();
  const { complete, status, replaying } = useIntro();
  const [selectedPanel, setPanel] = useState<Panel>(null);
  const pendingTravel = status === 'pending' && settings.locationMode === 'gps' ? resumedCandidate : null;
  const panel = selectedPanel ?? (pendingTravel ? 'travel' : null);
  const modalVisible = panel !== null;
  useLayoutEffect(() => {
    onModalChange?.(modalVisible);
    return () => onModalChange?.(false);
  }, [modalVisible, onModalChange]);
  const [error, setError] = useState('');
  const [locationBlocked, setLocationBlocked] = useState(false);
  useEffect(() => {
    if (!locationBlocked) return;
    let current = true;
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      void getForegroundPermissionsAsync().then(permission => {
        if (current && (permission.granted || permission.canAskAgain)) {
          setLocationBlocked(false);
          setError('');
        }
      }).catch(() => {});
    });
    return () => { current = false; sub.remove(); };
  }, [locationBlocked]);
  const [remindersDeclined, setDeclined] = useState(false);
  const [railWidth, setRailWidth] = useState(0);
  const grabOffset = useRef(0);
  const rtl = I18nManager.isRTL;
  // Let vertical movement scroll the sheet. Until horizontal travel wins,
  // touching the rail alone should neither move time nor produce feedback.
  const railPan = usePanGesture({
    runOnJS: true,
    enabled: railWidth > 0,
    activeOffsetX: [-SCRUB_SLOP, SCRUB_SLOP],
    failOffsetY: [-SCRUB_SLOP, SCRUB_SLOP],
    maxPointers: 1,
    onBegin: e => {
      grabOffset.current = scrubGrabOffset(scrubTrackX(e.x, railWidth, rtl), clock.fraction * railWidth);
    },
    onActivate: () => hapticGrab(),
    onUpdate: e => {
      const x = scrubTrackX(e.x, railWidth, rtl) + grabOffset.current;
      clock.setFraction(Math.max(0, Math.min(1, x / railWidth)));
    },
  });
  const railTap = useTapGesture({
    runOnJS: true,
    maxDeltaY: SCRUB_SLOP,
    enabled: railWidth > 0,
    onDeactivate: e => {
      const x = scrubTrackX(e.x, railWidth, rtl);
      if (!e.canceled && !touchesThumb(x, clock.fraction * railWidth)) setTime(x / railWidth, hapticGrab);
    },
  });
  const railGesture = useExclusiveGestures(railPan, railTap);
  const [retry, setRetry] = useState(0);
  const [observedAt, setObservedAt] = useState(() => Date.now());
  const clockRevision = useDeviceClockRevision();
  const [proof, setProof] = useState<{ context: string; alerts: NextAlert[]; channelBlocked?: boolean; exact: Awaited<ReturnType<typeof getExactAlarmState>> } | null>(null);
  const [draft, setDraft] = useState<PrayerMask>(DEFAULT_SETTINGS.notifications.prayers);
  const [window, setWindow] = useState<Awaited<ReturnType<typeof observeReadingVisit>>>(null);
  const [viewport, setViewport] = useState(0);
  const [scrollY, setScrollY] = useState(0);
  const [rows, setRows] = useState<Partial<Record<MeasuredRow, RowFrame>>>({});
  function measure(row: MeasuredRow, event: LayoutChangeEvent) {
    const { y, height: rowHeight } = event.nativeEvent.layout;
    setRows(old => old[row]?.y === y && old[row]?.height === rowHeight ? old : { ...old, [row]: { y, height: rowHeight } });
  }
  function visible(row: MeasuredRow) {
    const frame = rows[row];
    return !!frame && viewport > 0 && frame.y < scrollY + viewport && frame.y + frame.height > scrollY;
  }
  const readingVisible = visible('reading');
  const reminderVisible = visible('reminder');
  const widgetPlaced = useWidgetPlaced();
  const widgetVisible = !widgetPlaced && visible('widget');
  const context = JSON.stringify([coords, settings, clockRevision]);
  const placeKey = reminderPlace(settings, coords, label);
  const placeIdentity = reminderPlace(settings);
  const personal = source !== 'default';
  const place = personal ? label : 'Stockholm';
  const enabled = settings.notifications.enabled;
  if (enabled && remindersDeclined) setDeclined(false);
  const declined = remindersDeclined && !enabled;
  if (proof && (!active || !enabled || proof.context !== context)) setProof(null);
  const occasion = window === 'session_1' ? 'first_session' : 'later';
  const isLive = clock.mode === 'live' && clock.dayOffset === 0;
  const now = clock.now;
  const viewedTime = clock.fraction === 1 ? '24:00' : formatTime(new Date(now));
  const gpsIntent = useRef(0);
  const locatingRequest = useRef(false);
  const [requestedFix, setTravelFix] = useState<LatLng | null>(null);
  const travelFix = selectedPanel === 'travel' ? requestedFix : pendingTravel;
  const dragStart = useRef(0);
  const shown = useRef(new Set<string>());
  const stepShown = useRef('');
  const settled = useRef(false);

  useEffect(() => () => { gpsIntent.current += 1; }, []);
  useEffect(() => {
    if (!active) return;
    let current = true;
    const heartbeat = () => void observeReadingVisit().then(value => { if (current) setWindow(value); });
    heartbeat();
    const timer = setInterval(heartbeat, 60_000);
    return () => { current = false; clearInterval(timer); };
  }, [active]);
  function finish(outcome: 'completed' | 'skipped', granted = enabled) {
    if (!settled.current && status === 'pending') {
      settled.current = true;
      complete(outcome, false);
      void analytics.track(outcome === 'completed' ? ANALYTICS_EVENTS.INTRO_COMPLETED : ANALYTICS_EVENTS.INTRO_SKIPPED,
        { at_step: opening ? 'map' : 'reading', replay: !!replaying, location_source: source, reminders: granted ? 'on' : 'off' });
    }
  }
  const restoreHandoff = useEffectEvent((answer: Awaited<ReturnType<typeof readReminderAuthorization>>, mask: PrayerMask) => {
    if (answer === 'granted' || answer === 'denied') {
      if (answer === 'granted') {
        void setReminderOrigin('first_reading');
        update({ notifications: reminderSelection(mask) });
        void analytics.track(ANALYTICS_EVENTS.REMINDERS_TOGGLED, { enabled: true, source: 'first_reading' });
      } else {
        setDeclined(true);
        void recordReminderDenial();
      }
      void noteNotificationResolved();
      if (answer === 'denied') void clearReminderDraft();
      if (!comparison) finish('completed', answer === 'granted');
    } else {
      setDraft(mask);
      setPanel('preview');
    }
  });
  useEffect(() => {
    if (!settingsReady || opening || enabled || !personal || pendingTravel) return;
    let current = true;
    void readReminderDraft(placeKey).then(async mask => {
      if (!current || !mask) return;
      const answer = await readReminderAuthorization();
      if (current) restoreHandoff(answer, mask);
    });
    return () => { current = false; };
  }, [opening, settingsReady, enabled, personal, placeKey, pendingTravel]);

  useEffect(() => {
    if (!active || !readingVisible || !isLive || panel || !next || !window) return;
    void firstReadingEventOnce(personal ? 'personal' : 'default', () => {
      void analytics.track(ANALYTICS_EVENTS.FIRST_PRAYER_READING_VIEWED, { location_source: source });
    });
  }, [active, readingVisible, isLive, panel, next, window, personal, source]);
  useEffect(() => {
    if (!active || !viewport || !window) return;
    const step = panel === 'preview' ? 'notifications' : panel === 'city' || panel === 'location' ? 'location' : opening ? 'map' : 'reading';
    if (stepShown.current !== step) {
      stepShown.current = step;
      void analytics.track(ANALYTICS_EVENTS.ONBOARDING_STEP_VIEWED, { step, index: opening ? 0 : panel === 'preview' ? 2 : 1, replay: !!replaying });
    }
    const surface = 'dock';
    if (opening || panel || !isLive) { shown.current.clear(); return; }
    function offer(kind: 'reminder' | 'widget') {
      const key = [surface, kind, declined, enabled].join();
      if (shown.current.has(key)) return;
      shown.current.add(key);
      void analytics.track(ANALYTICS_EVENTS.RETURN_OFFER_VIEWED, { kind, surface, occasion });
    }
    if (reminderVisible && personal && !declined && !enabled && surface === 'dock') offer('reminder');
    if (widgetVisible && surface === 'dock') offer('widget');
  }, [active, viewport, window, replaying, panel, opening, declined, enabled, occasion, personal, isLive, reminderVisible, widgetVisible]);

  useEffect(() => {
    if (!active || !settingsReady) return;
    if (!enabled || !personal) return;
    let current = true;
    void Promise.all([verifyPrayerSchedule(coords, settings), getExactAlarmState()]).then(([evidence, exact]) => {
      const { alerts } = evidence;
      if (!current) return;
      setObservedAt(Date.now());
      setProof({ context, alerts, exact, channelBlocked: evidence.channelBlocked });
      if (alerts.length) notifyScheduleVerified();
    }).catch(() => { if (current) setProof({ context, alerts: [], exact: 'unknown' }); });
    return () => { current = false; };
  }, [enabled, personal, settingsReady, active, coords, settings, context, retry]);
  useEffect(() => {
    if (!active || !enabled) return;
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') { setProof(null); setRetry(n => n + 1); }
    });
    return () => sub.remove();
  }, [active, enabled]);
  const verified = active && enabled && proof?.context === context ? proof.alerts.filter(a => a.fireAt.getTime() > Math.max(observedAt, isLive ? now : 0)) : [];
  const first = verified[0];
  const firstFire = first?.fireAt.getTime();
  useEffect(() => {
    if (!firstFire) return;
    const timer = setTimeout(() => setObservedAt(Date.now()),
      Math.min(2_147_483_647, Math.max(1, firstFire - Date.now())));
    return () => clearTimeout(timer);
  }, [firstFire, observedAt]);
  const missing = useMemo(() => {
    if (!proof || !enabled) return false;
    const choices = upcomingPrayerAlerts(coords, settings, Math.max(now, observedAt));
    return Object.entries(settings.notifications.prayers).some(([key, selected]) => {
      const expected = choices.find(a => a.key === key);
      return selected && (!expected || !proof.alerts.some(a => a.key === key && a.fireAt.getTime() === expected.fireAt.getTime()));
    });
  }, [proof, enabled, coords, settings, now, observedAt]);
  const hasBell = (at: Date, key: string) => verified.some(a => a.key === key && a.at.getTime() === at.getTime());
  const places = useMemo(() => getPlaces().filter(p => ['Stockholm', 'Göteborg', 'Malmö'].includes(p.name)).slice(0, 3), []);
  const remaining = next ? prayerCountdown(next.at - now).text : null;
  const occurrenceDay = next ? prayerDayLabel(next.at, clock.todayStart) : null;
  const time = next ? formatTime(new Date(next.at)) : '—';
  const name = next ? PRAYER_LABELS[next.key] : 'Ingen beräknad tid';
  const home = Platform.OS === 'android' ? 'startskärmen' : 'hemskärmen';
  const normal = [type.body, { color: c.ink }];
  const muted = [type.caption, { color: c.inkMuted }];
  async function persistStep(step: number) {
    if (replaying || status !== 'pending' || await saveIntroStep(step)) return true;
    setPanel(null);
    setError('Det gick inte att spara. Försök igen.');
    return false;
  }
  function showReading() {
    setPanel(null);
    setError('');
    onRead();
  }
  function read() {
    showReading();
    void persistStep(1);
  }
  function openWidget() {
    setPanel('widget');
  }
  async function pick(p: SwedishPlace, shortcut = false) {
    const feedback = beginFeedback();
    const intent = ++gpsIntent.current;
    if (!await persistStep(1) || intent !== gpsIntent.current) return;
    dismissResumedCandidate();
    void clearReminderDraft();
    const previous = settings.manualLocation;
    if (shortcut && (settings.locationMode !== 'manual' || previous?.latitude !== p.lat || previous.longitude !== p.lon || previous.name !== p.name)) {
      feedback(hapticSelection);
    }
    update({ locationMode: 'manual', manualLocation: namedPlace(p) });
    void analytics.track(ANALYTICS_EVENTS.LOCATION_SET, { source: 'manual', context: 'intro' });
    showReading();
  }
  function closePanel() {
    gpsIntent.current += 1;
    dismissResumedCandidate();
    setError('');
    setPanel(null);
  }
  async function acceptFix(fix: LatLng, feedback = beginFeedback()) {
    const intent = ++gpsIntent.current;
    if (!await persistStep(2) || intent !== gpsIntent.current) return;
    if (fix === pendingTravel) {
      // The reader explicitly accepted a different place. Carry the exact
      // selection across that decision before publishing the new coordinate.
      const previous = await acceptedGpsForResume();
      const mask = previous && await readReminderDraft(reminderPlace(settings, previous));
      if (intent !== gpsIntent.current) return;
      try {
        if (mask) await saveReminderDraft(reminderPlace(settings, fix), mask);
      } catch { setError('Det gick inte att spara. Försök igen.'); return; }
    } else await clearReminderDraft();
    if (intent !== gpsIntent.current) return;
    confirmFirstRunGps(fix);
    feedback(hapticSuccess);
    update({ locationMode: 'gps' });
    void analytics.track(ANALYTICS_EVENTS.LOCATION_SET, { source: 'gps', context: 'intro' });
    showReading();
  }
  async function locate() {
    if (locatingRequest.current) return;
    locatingRequest.current = true;
    const feedback = beginFeedback();
    const intent = ++gpsIntent.current;
    let fix: LatLng | undefined;
    const result = await refresh('intro', coords => { fix = coords; }, true);
    locatingRequest.current = false;
    if (intent !== gpsIntent.current) return;
    if (result === 'busy') return;
    setLocationBlocked(result === 'blocked');
    if (result === 'ok' && fix) {
      if (nearestPlace(fix.latitude, fix.longitude).distanceKm > MAX_PLACE_LABEL_DISTANCE_KM) {
        setTravelFix(fix);
        setPanel('travel');
      } else await acceptFix(fix, feedback);
    } else {
      setPanel('city');
      feedback(hapticWarning);
      setError(result === 'blocked' ? '' : 'Det gick inte att hämta din plats.');
    }
  }
  async function openMethod() {
    if (!await persistStep(opening ? 0 : source === 'gps' ? 2 : 1)) return;
    closePanel();
    router.push('/berakning');
  }
  const method = <Pressable accessibilityRole="button" onPress={() => void openMethod()} style={({ pressed }) => [styles.method, pressed && styles.pressed]}>
    <Text style={muted}>Beräkning: {settings.calculationMethod === 'Turkey' ? 'Diyanet' : methodLabel(settings)} · <Text style={{ color: c.accent }}>Ändra</Text></Text></Pressable>;
  const bell = <Icon name="notifications" size={14} color={c.highlightText} />;
  async function dismiss() {
    const intent = ++gpsIntent.current;
    if (!personal && !replaying && status === 'pending') {
      try { await keepFirstRunFallback(); }
      catch { setError('Det gick inte att spara. Försök igen.'); return; }
    }
    if (intent !== gpsIntent.current) return;
    finish(personal ? 'completed' : 'skipped');
    onDismiss();
  }

  const confirmation = <>
    <Text accessibilityLiveRegion="polite" style={[comparison ? type.callout : type.bodyStrong, { color: first ? c.highlightText : c.inkMuted }]}>
      {first ? `Nästa påminnelse · ${dayWord(first.fireAt, now)} ${formatTime(first.fireAt)}` : proof ? 'Det gick inte att bekräfta någon påminnelse.' : 'Kontrollerar påminnelserna …'}</Text>
    {first && Platform.OS === 'android' && proof?.exact === 'unknown' && <FirstRunButton label="Kontrollera alarmåtkomst" onPress={() => setRetry(v => v + 1)} />}
    {proof?.channelBlocked && <FirstRunButton label="Öppna notisinställningar" trailingIcon="externalLink" onPress={openNotificationSettings} />}
    {first && missing && <Text style={muted}>Det gick inte att bekräfta alla påminnelser.</Text>}
    {proof && (!first || missing) && <FirstRunButton label="Försök igen" onPress={() => { setProof(null); setRetry(v => v + 1); }} />}
    {first && Platform.OS === 'android' && proof?.exact === 'denied' && <><Text style={muted}>Påminnelserna kan bli försenade.</Text><FirstRunButton label="Alarm och påminnelser" trailingIcon="externalLink" onPress={openExactAlarmSettings} /></>}
    <FirstRunButton label="Ändra påminnelser" trailingIcon="chevronRight" onPress={() => router.push('/notiser')} />
  </>;
  const exit = comparison || !opening ? dismiss : read;
  usePendingBack(active && !panel, exit);
  return <>
    <View onAccessibilityEscape={exit} onLayout={e => onHeight(e.nativeEvent.layout.height)}
      style={[styles.sheet, cardInsets, { maxHeight: height * (sheet ? 0.66 : 0.71), bottom: sheet ? 0 : inset.bottom + 6,
        paddingBottom: sheet ? Math.max(12, inset.bottom) : 8, backgroundColor: sheet ? c.paper : c.surface, borderColor: c.border }]}>
      <ScrollView onLayout={e => setViewport(e.nativeEvent.layout.height)}
        scrollEventThrottle={32} onScroll={e => setScrollY(e.nativeEvent.contentOffset.y)}
        contentContainerStyle={{ paddingHorizontal: sheet ? space.xl : space.lg }} keyboardShouldPersistTaps="handled">
        {comparison ? <>
          <View style={styles.crown}>
            <Text accessibilityRole="header" style={[type.headline, { flexShrink: 1, color: c.ink }]}>
              {opening ? 'Välj din stad' : place}
            </Text>
            <FirstRunButton label={opening ? 'Sök ort' : 'Byt stad'} icon={opening ? 'search' : undefined}
              onPress={() => setPanel('city')} />
          </View>
          {opening ? <>
            <View style={styles.cities}>{places.map(p => <FirstRunButton key={p.lon} outline label={p.name} onPress={() => void pick(p, true)} />)}</View>
            <FirstRunButton filled icon="myLocation" label="Använd min plats" onPress={() => setPanel('location')} />
            <View style={styles.crown}>
              {method}
              <FirstRunButton label="Hoppa över" onPress={() => void dismiss()} />
            </View>
          </> : <>
            <View onLayout={e => measure('reading', e)} style={[styles.localTime, { borderColor: c.hairline }]}>
              <View style={{ flexShrink: 1 }}>
                <Text style={muted}>Nästa bön{occurrenceDay && ' · ' + occurrenceDay}</Text>
                <Text style={[type.title, { color: c.ink }]}>{name}</Text>
              </View>
              <Text style={[styles.hero, mono, { color: c.ink }]}>{time}</Text>
            </View>
            {next && (comparison.available || comparison.earlier) && <>
              <Text style={[type.callout, { color: c.inkMuted }]}>
                Bönetiderna följer solen. När linjen når din stad börjar bönen.
              </Text>
              <View style={[styles.moments, { backgroundColor: c.paperSunken }]}>
                {[true, false].map(earlier => {
                  const selected = earlier === comparison.earlier;
                  const caption = earlier ? '10 min före' : 'Vid bönestart';
                  const moment = formatTime(new Date(next.at - (earlier ? 600000 : 0)));
                  return <Pressable key={caption} accessibilityRole="button" accessibilityLabel={caption + ', ' + moment} accessibilityState={{ selected }}
                    onPress={() => { if (!selected) { hapticSelection(); comparison.select(earlier); } }}
                    style={[styles.moment, selected && { backgroundColor: c.surface }]}>
                    <Text style={[type.label, { color: selected ? c.accent : c.inkMuted, textAlign: 'center' }]}>{caption}</Text>
                  </Pressable>;
                })}
              </View>
            </>}
            <View style={[styles.actions, { borderColor: c.hairline }]}>
              {widgetPlaced ? <Text style={muted}>Widgeten finns på {home}.</Text> :
                <FirstRunButton row icon="add" label="Lägg till widget" trailingIcon="chevronRight"
                  onLayout={e => measure('widget', e)} onPress={openWidget} />}
              {enabled ? confirmation : declined ?
                <FirstRunButton row icon="notificationsOff" label="Öppna notisinställningar" onPress={openNotificationSettings} /> :
                <FirstRunButton row icon="notifications" label="Välj påminnelser" trailingIcon="chevronRight"
                  disabled={!settingsReady} onLayout={e => measure('reminder', e)} onPress={() => { setError(''); setPanel('preview'); }} />}
              {alarmKit && <FirstRunButton row icon="alarm" label="Larm för nästa fajr" trailingIcon="chevronRight"
                onPress={() => router.push('/fajr-larm')} />}
            </View>
          </>}
        </> : opening ? <>
          <Pressable accessibilityRole="button" accessibilityLabel="Visa bönetiderna" onPress={exit} onTouchStart={e => { dragStart.current = e.nativeEvent.pageY; }}
            onTouchEnd={e => { if (e.nativeEvent.pageY - dragStart.current > 48) void exit(); }} style={({ pressed }) => [styles.crown, pressed && styles.pressed]}>
            <View><Text style={muted}>{formatGregorian(new Date(clock.dayStart))}</Text>
              <Text style={[type.headline, { color: c.ink }]}>{place}<Text style={muted}>{!personal && ' · förvald'}</Text></Text></View>
            <Icon name="chevronDown" color={c.inkMuted} size={16} /></Pressable>
          <View onLayout={e => measure('reading', e)} style={[styles.reading, { borderColor: c.hairline }]}>
            <View><Text style={muted}>Nästa bön{occurrenceDay && ' · ' + occurrenceDay}</Text><Text style={[type.title, { color: c.ink }]}>{name}</Text></View>
            <View style={{ alignItems: 'flex-end' }}><Text style={[styles.hero, mono, { color: c.ink }]}>{time}</Text>
              {remaining && <Text style={[type.body, { color: c.highlightText }]}>{remaining}</Text>}</View></View>
          {method}<View style={[styles.crown, { borderTopWidth: 1, borderColor: c.hairline }]}>
            <Text style={[type.bodyStrong, { color: c.ink }]}>Välj din stad</Text>
            <FirstRunButton icon="search" label="Sök ort" onPress={() => setPanel('city')} /></View>
          <View style={styles.cities}>{places.map(p => <FirstRunButton key={p.lon} outline label={p.name} onPress={() => void pick(p, true)} />)}</View>
        </> : <>
          <Pressable accessibilityRole="button" accessibilityLabel="Stäng tidtabellen" onPress={dismiss} style={({ pressed }) => [styles.gripArea, pressed && styles.pressed]}>
            <View style={[styles.grip, { backgroundColor: c.handle }]} /></Pressable>
          <View style={styles.crown}><View style={{ flexShrink: 1 }}>
            <Text style={[type.bodyStrong, { color: c.ink }]}>{formatGregorian(new Date(clock.dayStart))}</Text>
            <Text style={muted}>{formatHijri(zonePrayerDate(clock.dayStart), settings.hijriOffset)}</Text></View>
            <View style={styles.controls}>{([-1, 1] as const).map(n => <Pressable key={n} accessibilityRole="button"
              accessibilityLabel={n < 0 ? 'Föregående dag' : 'Nästa dag'} disabled={n * clock.dayOffset >= MAX_DAY_OFFSET} onPress={() => stepDay(n)} style={({ pressed }) => [styles.arrow, pressed && styles.pressed]}>
              <Icon name={n < 0 ? 'chevronLeft' : 'chevronRight'} size={14} color={c.accent} /></Pressable>)}</View></View>
          {PRAYER_ORDER.map(key => {
            const highlighted = next?.at === times[key].getTime() && next.key === key;
            const confirmed = hasBell(times[key], key);
            const rowTime = formatTime(times[key]);
            return <View key={key} accessible accessibilityLabel={`${PRAYER_LABELS[key]}, ${rowTime}${confirmed ? ', påminnelse bekräftad' : ''}`} style={[styles.timeRow, highlighted && { backgroundColor: c.highlightSoft }]}>
              <Text style={[normal, highlighted && { color: c.highlightText, fontWeight: '700' }]}>{PRAYER_LABELS[key]}</Text>
              <View style={styles.controls}>{confirmed && bell}<Text style={[normal, mono]}>{rowTime}</Text></View></View>;
          })}
          {method}<View onLayout={e => measure('reading', e)} style={[styles.crown, { borderTopWidth: 1, borderColor: c.hairline }]}>
            <Text style={normal}><Text style={{ fontWeight: '700' }}>{name}</Text> {remaining}</Text>
            <Text style={[muted, { flexShrink: 1 }]}>{place}{!personal && ' · förvald'}</Text></View>
          <GestureDetector gesture={railGesture}>
            <View accessible accessibilityRole="adjustable" accessibilityLabel="Tid på kartan"
              accessibilityValue={{ text: viewedTime }}
              accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
              onAccessibilityAction={({ nativeEvent: { actionName } }) => {
                if (actionName === 'increment' || actionName === 'decrement') {
                  setTime(clock.fraction + (actionName === 'increment' ? 1 : -1) / 48, hapticSelection);
                }
              }}
              onLayout={e => setRailWidth(Math.max(0, e.nativeEvent.layout.width - 2 * SCRUB_RADIUS))}
              style={styles.railTarget}>
              <View pointerEvents="none" style={[styles.rail, { backgroundColor: c.border }]}>
                {PRAYER_ORDER.map(k => {
                  const fraction = (times[k].getTime() - clock.dayStart) / clock.dayLength;
                  return fraction >= 0 && fraction <= 1 && <View key={k} style={[styles.dot, { start: `${fraction * 100}%`, backgroundColor: c.highlight }]} />;
                })}
                <View style={[styles.thumb, { start: `${clock.fraction * 100}%`, backgroundColor: c.highlightText }]} />
              </View>
            </View>
          </GestureDetector>
          <View style={styles.tomorrow}><Text style={muted}>{Number.isFinite(tomorrow.getTime()) ? dayWord(tomorrow, clock.todayStart).replace(/^./, ch => ch.toUpperCase()) : 'Nästa dag'} i {place} · </Text>
            {hasBell(tomorrow, 'fajr') && bell}<Text style={[type.label, { color: c.ink }]}>Fajr {formatTime(tomorrow)}</Text></View>
          {!isLive ? <View style={styles.crown}>
            <Text style={[type.label, { color: c.accent, flexShrink: 1 }]}>Förhandsvisning · {viewedTime}</Text>
            <FirstRunButton label="Nu" onPress={() => { hapticSelection(); onLive(); }} />
          </View> : declined && widgetPlaced ? null : declined ? <View onLayout={e => measure('widget', e)} style={[styles.widget, { backgroundColor: c.paperSunken }]}>
            <View style={{ flexShrink: 1 }}><Text style={muted}>Nästa bön</Text><Text style={normal}>{name}</Text><Text style={[type.headline, { color: c.ink }]}>{time}</Text></View>
            <View style={{ flex: 1 }}>
              <FirstRunButton filled label="Lägg till widget" onPress={openWidget} /></View></View>
            : <>
              {enabled ? confirmation
                : <FirstRunButton filled onLayout={e => measure('reminder', e)} disabled={!settingsReady} label={personal ? 'Påminn mig vid varje bön' : 'Välj stad för påminnelser'}
                  onPress={() => { setError(''); setPanel(personal ? 'preview' : 'city'); }} />}
              {!widgetPlaced && <FirstRunButton onLayout={e => measure('widget', e)} label="Lägg till widget" trailingIcon="chevronRight" onPress={openWidget} />}
            </>}
        </>}
        {!!error && !panel && <Text accessibilityLiveRegion="polite" style={muted}>{error}</Text>}
      </ScrollView>
      {comparison && !opening && <View style={{ paddingHorizontal: space.xl, paddingTop: space.sm }}>
        <FirstRunButton filled label="Klart" onPress={() => void dismiss()} />
      </View>}
    </View>
    {panel === 'preview' && <ReminderPreview setup={!!comparison} key={placeIdentity} initial={draft} now={now} placeKey={placeKey} occasion={occasion} onClose={closePanel} onMethod={() => void openMethod()}
      onAnswer={answer => { closePanel(); setDeclined(answer === 'denied'); if (answer === 'unknown') setError('Det gick inte att kontrollera notiserna. Försök igen.');
        else if (!comparison) finish('completed', answer === 'granted'); }} />}
    {panel === 'widget' && <WidgetGuide simple={!!comparison} now={now} onClose={closePanel} occasion={occasion} />}
    {panel !== null && panel !== 'widget' && panel !== 'preview' && <Modal visible onRequestClose={closePanel} presentationStyle="pageSheet">
      <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }}><View style={[{ flex: 1, paddingHorizontal: space.xl }, column]}>
        <View style={styles.crown}><Text accessibilityRole="header" style={[type.title, { color: c.ink, flex: 1 }]}>{panel === 'city' ? 'Välj stad' : panel === 'location' || panel === 'travel' ? 'Bönetider där du är' : 'Bönetider på ' + home}</Text>
          <FirstRunButton label="Stäng" onPress={closePanel} /></View>
        {panel === 'city' ? <PlacePicker selected={settings.manualLocation} onPick={p => void pick(p)}>
          {locationBlocked
            ? <><Text accessibilityLiveRegion="polite" style={normal}>Tillåt platsåtkomst i appinställningarna eller välj stad.</Text>
              <FirstRunButton label={openSystemSettingsLabel()} trailingIcon="externalLink" onPress={openSystemSettings} /></>
            : !error && <FirstRunButton label="Använd min plats" onPress={() => setPanel('location')} />}
          {!!error && <><Text accessibilityLiveRegion="polite" style={normal}>{error}</Text>
            {!locationBlocked && <FirstRunButton label="Försök igen" disabled={locating} onPress={() => void locate()} />}</>}</PlacePicker>
          : panel === 'travel' && travelFix ? <><Text style={normal}>{nearestPlace(travelFix.latitude, travelFix.longitude).distanceKm > MAX_PLACE_LABEL_DISTANCE_KM
            ? 'Din plats ligger utanför Sverige. Använd den för bönetider?' : 'Din plats har ändrats. Använd den för bönetider?'}</Text>
            <Text style={muted}>{travelFix.latitude.toFixed(2)}°, {travelFix.longitude.toFixed(2)}°</Text>
            {!!error && <Text accessibilityLiveRegion="polite" style={normal}>{error}</Text>}
            <FirstRunButton filled label="Använd den här platsen" onPress={() => void acceptFix(travelFix)} /><FirstRunButton label="Välj stad" onPress={() => setPanel('city')} /></>
          : panel === 'location' ? <><Text style={normal}>Ungefärlig plats räcker.</Text>
            <FirstRunButton filled disabled={locating} label="Fortsätt" onPress={() => void locate()} />
            <FirstRunButton label="Välj stad" onPress={() => { gpsIntent.current += 1; setPanel('city'); }} /></>
          : null}
      </View></SafeAreaView></Modal>}
  </>;
}

// This sheet stands where the dock will stand, and becomes it. So it is cut from the dock's
// cloth: the floating-card radius, the dock's own grab handle (same size, same `handle`
// ink), and the spacing scale every other card on the map uses. It used to carry its own
// near-misses of all three — an 18 radius against 22, a 3 dp grip in a text ink against the
// dock's 5 dp handle — so the card changed shape slightly at the moment it handed over.
const styles = StyleSheet.create({
  localTime: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: space.sm },
  moments: { flexDirection: 'row', marginVertical: space.sm, borderRadius: radius.md, padding: space.xs },
  moment: { flex: 1, minHeight: touchTarget, justifyContent: 'center', borderRadius: radius.sm },
  actions: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space.xs },
  sheet: { position: 'absolute', borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.xl, overflow: 'hidden' },
  crown: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', paddingVertical: space.xs, gap: space.xs },
  reading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, paddingTop: space.md, marginTop: space.sm },
  // The one display numeral on the opening plate. Off the type scale on purpose, like the
  // qibla's bearing: a size used once is a drawing, not a tier.
  hero: { fontSize: 46, fontWeight: '600', letterSpacing: -2 },
  cities: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: space.xs, paddingBottom: space.sm },
  pressed: { opacity: 0.6 },
  method: { minHeight: touchTarget, justifyContent: 'center', alignSelf: 'flex-start' },
  gripArea: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  grip: { width: 38, height: 5, borderRadius: 3 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  arrow: { width: touchTarget, minHeight: touchTarget, alignItems: 'center', justifyContent: 'center' },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between', borderRadius: radius.sm, paddingVertical: 2, paddingHorizontal: space.sm },
  railTarget: { marginHorizontal: -space.lg, paddingHorizontal: SCRUB_RADIUS, height: 2 * SCRUB_RADIUS, justifyContent: 'center' },
  rail: { height: 2 },
  dot: { position: 'absolute', width: 5, height: 5, borderRadius: 3, top: -2, marginStart: -2.5 },
  thumb: { position: 'absolute', width: 8, height: 8, borderRadius: 4, top: -3, marginStart: -4 },
  tomorrow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginVertical: space.sm },
  widget: { flexDirection: 'row', alignItems: 'center', gap: space.md, borderRadius: radius.lg, padding: space.md },

});

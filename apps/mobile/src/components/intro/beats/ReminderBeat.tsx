// Beat three: reminders.
//
// The reader has just watched their next prayer arrive on the map; this beat offers to tell
// them when it does. What they are agreeing to is shown before they are asked: the actual
// notification, with their own next prayer and its time, on the plate. The choice of which
// prayers is there but folded away, because the default (all five) is the right answer for
// nearly everyone and five switches are a lot to put in front of a yes.
//
// One filled button, and it is the one that opens the system's own question. The way past
// without answering is the surface's »Hoppa över«, not a second button here.
//
// After a grant the beat does not congratulate: it shows the next alert the OS actually
// holds (useVerifiedReminders), or says plainly that it could not confirm one.
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { AppState, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { usePendingBack } from '@/components/nav/usePendingBack';
import { AppSwitch } from '@/components/ui/AppSwitch';
import { Icon } from '@/components/ui/Icon';
import { alertContent } from '@/lib/alert-copy';
import { ANALYTICS_EVENTS, analytics } from '@/lib/analytics';
import { clearReminderDraft, type PrayerMask, reminderSelection, saveReminderDraft } from '@/lib/first-run';
import { hapticSelection, hapticToggle } from '@/lib/haptics';
import { useLocation } from '@/lib/location/context';
import { getNotificationPermissionState, NOTIFY_PRAYERS, upcomingPrayerAlerts } from '@/lib/notifications';
import { useNotificationPermission } from '@/lib/notifications-permission';
import { formatTime, PRAYER_LABELS, PRAYER_SWEDISH_NAMES } from '@/lib/prayer-times';
import { useSettings } from '@/lib/settings/context';
import { DEFAULT_SETTINGS } from '@/lib/settings/types';
import { openExactAlarmSettings, openNotificationSettings, openNotificationSettingsLabel, systemNotifications } from '@/lib/system-settings';
import { useAnnouncement } from '@/lib/useAnnouncement';
import { mono, motion, radius, shadow, space, type } from '@/theme/tokens';
import { useColors } from '@/theme/useColors';

import { BeatLead, BeatNote, BeatTitle, IntroButton } from '../parts';
import { Plate } from '../Plate';
import { dayWord } from '../ReminderPreview';
import { useVerifiedReminders } from '../useVerifiedReminders';

const COUNT_WORDS = ['Ingen', 'En', 'Två', 'Tre', 'Fyra'];

export function ReminderBeat({ now, initial, placeKey, declined, occasion, onMask, onAnswer, onNext }: {
  /** The real now. */
  now: number;
  /** The prayers switched on when the beat opens: all five, or a choice restored after the
   *  app was away for the system's question. */
  initial: PrayerMask;
  /** Identifies the place and calculation the choice is for (lib/first-run's reminderPlace). */
  placeKey: string;
  /** The system has said no, here or earlier. */
  declined: boolean;
  occasion: 'first_session' | 'later';
  /** The choice changed. Kept above the beat, so it is still there after a step back. */
  onMask: (mask: PrayerMask) => void;
  onAnswer: (answer: 'granted' | 'denied' | 'unknown') => void;
  onNext: () => void;
}) {
  const c = useColors();
  const { settings } = useSettings();
  const { coords, label, place } = useLocation();
  const { setEnabled } = useNotificationPermission();
  const enabled = settings.notifications.enabled;
  const [mask, setMask] = useState(initial);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  // Refused before this beat was ever shown (a reinstall, or the system's settings).
  const [blocked, setBlocked] = useState(false);
  const pending = useRef(false);
  const alive = useRef(true);
  const evidence = useVerifiedReminders(true, now, true);

  useEffect(() => {
    alive.current = true;
    void analytics.track(ANALYTICS_EVENTS.RETURN_OFFER_VIEWED, { kind: 'reminder', surface: 'notification_preview', occasion });
    return () => { alive.current = false; };
  }, [occasion]);
  const onPermission = useEffectEvent((state: Awaited<ReturnType<typeof getNotificationPermissionState>>) => {
    setBlocked(state === 'denied');
    // Refused here and since allowed in the phone's settings: the offer stands again.
    if (declined && state === 'granted') onAnswer('unknown');
  });
  useEffect(() => {
    let current = true;
    const read = () => void getNotificationPermissionState().then(state => { if (current) onPermission(state); });
    read();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') read(); });
    return () => { current = false; subscription.remove(); };
  }, []);

  // Every prayer's next occurrence, for the times beside the switches and for the sample.
  const upcoming = useMemo(() => upcomingPrayerAlerts(coords, {
    ...settings, notifications: reminderSelection(settings.notifications, DEFAULT_SETTINGS.notifications.prayers),
  }, now), [coords, settings, now]);
  const count = NOTIFY_PRAYERS.filter(key => mask[key]).length;
  const chosen = enabled ? settings.notifications.prayers : mask;
  const next = upcoming.find(a => a.key !== 'sunrise' && a.key !== 'lastThird' && chosen[a.key]);
  const sample = next && next.key !== 'lastThird' ? alertContent(next.key, next.at, settings.notifications.lead[next.key]) : null;

  async function submit() {
    if (pending.current || !count) return;
    pending.current = true;
    setBusy(true);
    setNote('');
    try { await saveReminderDraft(placeKey, mask); }
    catch {
      pending.current = false;
      if (alive.current) { setNote('Det gick inte att spara ditt val. Försök igen.'); setBusy(false); }
      return;
    }
    if (!alive.current) return;
    const answer = await setEnabled(true, 'first_reading', mask, () => alive.current);
    if (!alive.current) return;
    if (answer === 'denied') await clearReminderDraft();
    if (!alive.current) return;
    pending.current = false;
    setBusy(false);
    if (!answer) return;
    if (answer !== 'granted' && answer !== 'denied') setNote('Det gick inte att kontrollera notiserna. Försök igen.');
    onAnswer(answer === 'granted' || answer === 'denied' ? answer : 'unknown');
  }

  const refused = !enabled && (declined || blocked);
  const picking = choosing && !enabled && !refused;
  // Android Back closes the open list before it leaves the beat.
  usePendingBack(picking, () => setChoosing(false));
  const first = evidence.first;
  const firstName = first ? (first.key === 'lastThird' ? 'Nattens sista tredjedel' : PRAYER_LABELS[first.key]) : null;

  useAnnouncement(enabled && first && firstName ? `Nästa påminnelse: ${firstName} ${dayWord(first.at, now)} klockan ${formatTime(first.at)}.` : null);

  return (
    <View style={styles.beat}>
      <View style={styles.message}>
        <BeatTitle compact>Påminnelser</BeatTitle>
        <BeatLead>{place ? `En notis när bönen börjar i ${label}.` : 'En notis när bönen börjar där du är.'}</BeatLead>
      </View>

      {/* While the five switches are open they stand where the picture stood: the choice is
          the whole of the beat for that moment, and the surface keeps about its height. */}
      {!picking && (
        <Animated.View entering={FadeIn.duration(motion.base)}>
        <Plate scene="reminders">
          {sample && (
            // A drawing of the system's own banner, hidden from a screen reader: the same
            // words are in the rows below, and a mock notification read aloud is a real one
            // as far as the listener can tell.
            <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
              style={[styles.banner, { backgroundColor: c.surface, borderColor: c.hairline }]}>
              <Image source={require('../../../../assets/images/icon.png')} style={styles.icon} />
              <View style={styles.bannerText}>
                <View style={styles.bannerHead}>
                  <Text style={[type.micro, { color: c.inkMuted }]}>islam.se</Text>
                  <Text style={[type.micro, { color: c.inkFaint }]}>nu</Text>
                </View>
                <Text style={[type.bodyStrong, { color: c.ink }]}>{sample.title}</Text>
                <Text style={[type.callout, { color: c.inkMuted }]}>{sample.body}</Text>
              </View>
            </View>
          )}
        </Plate>
        </Animated.View>
      )}

      {enabled ? (
        <View style={styles.group}>
          <View accessible accessibilityLiveRegion="polite" style={styles.evidence}>
            <View style={[styles.seal, { backgroundColor: first ? c.highlightSoft : c.paperSunken }]}>
              <Icon name={first ? 'notifications' : 'notificationsOff'} size={20} color={first ? c.highlightText : c.inkMuted} />
            </View>
            <View style={styles.bannerText}>
              <Text style={[type.label, { color: c.inkMuted }]}>
                {first ? 'Nästa påminnelse' : evidence.checking ? 'Kontrollerar påminnelserna…' : 'Det gick inte att bekräfta påminnelserna'}
              </Text>
              {first && firstName && (
                <Text style={[type.bodyStrong, { color: c.ink }]}>
                  {firstName} {dayWord(first.at, now)} kl. <Text style={mono}>{formatTime(first.at)}</Text>
                </Text>
              )}
            </View>
          </View>
          {first && evidence.missing && <BeatNote tone="muted">Några påminnelser kunde inte bekräftas.</BeatNote>}
          {!evidence.checking && (!first || evidence.missing) && (
            <IntroButton tone="plain" style={styles.link} icon="replay" label="Försök igen" onPress={evidence.retry} />
          )}
          {/* Switched off in the system after it was allowed: trying again cannot help, the
              settings can. `channelBlocked` is Android's word for it, `blocked` covers iOS. */}
          {(evidence.channelBlocked || blocked) && (
            <IntroButton tone="plain" style={styles.link} trailingIcon="externalLink" label={openNotificationSettingsLabel()} onPress={openNotificationSettings} />
          )}
          {first && Platform.OS === 'android' && evidence.exact === 'denied' && (
            <View>
              <BeatNote tone="muted">Påminnelserna kan bli försenade utan åtkomst till alarm.</BeatNote>
              <IntroButton tone="plain" style={styles.link} trailingIcon="externalLink" label="Alarm och påminnelser" onPress={openExactAlarmSettings} />
            </View>
          )}
        </View>
      ) : refused ? (
        <View style={styles.group}>
          <BeatNote live tone="ink">{`${systemNotifications()} är avstängda för islam.se i telefonens inställningar.`}</BeatNote>
          <IntroButton tone="plain" style={styles.link} trailingIcon="externalLink" label={openNotificationSettingsLabel()} onPress={openNotificationSettings} />
        </View>
      ) : (
        <View>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: choosing }}
            accessibilityLabel={`${count === NOTIFY_PRAYERS.length ? 'Alla fem bönerna' : `${COUNT_WORDS[count]} av fem böner`}. ${choosing ? 'Klar' : 'Ändra'}`}
            onPress={() => { hapticSelection(); setChoosing(open => !open); }}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <Text style={[type.body, styles.grow, { color: c.ink }]}>
              {count === NOTIFY_PRAYERS.length ? 'Alla fem bönerna' : `${COUNT_WORDS[count]} av fem böner`}
            </Text>
            <Text style={[type.callout, { color: c.accent }]}>{choosing ? 'Klar' : 'Ändra'}</Text>
          </Pressable>
          {picking && NOTIFY_PRAYERS.map(key => {
            const slot = upcoming.find(a => a.key === key);
            const day = slot && dayWord(slot.at, now);
            const time = slot ? formatTime(slot.at) : 'Ingen beräknad tid';
            return (
              <Pressable
                key={key}
                accessibilityRole="switch"
                accessibilityState={{ checked: mask[key], disabled: busy }}
                accessibilityLabel={[PRAYER_LABELS[key], PRAYER_SWEDISH_NAMES[key], day, time].filter(Boolean).join(', ')}
                disabled={busy}
                onPress={() => {
                  if (pending.current) return;
                  hapticToggle(!mask[key]);
                  const chosen = { ...mask, [key]: !mask[key] };
                  setMask(chosen);
                  onMask(chosen);
                }}
                style={[styles.row, styles.divided, { borderTopColor: c.hairline }]}
              >
                <Text style={[type.body, styles.grow, { color: c.ink }]}>{PRAYER_LABELS[key]}</Text>
                <Text style={[type.callout, mono, { color: c.inkMuted }]}>{day === 'i morgon' && 'i morgon '}{time}</Text>
                <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  <AppSwitch value={mask[key]} />
                </View>
              </Pressable>
            );
          })}
        </View>
      )}

      {!!note && <BeatNote live tone="ink" style={styles.note}>{note}</BeatNote>}
      {enabled || refused
        ? <IntroButton label="Fortsätt" onPress={onNext} />
        : <IntroButton label="Slå på påminnelser" busy={busy} disabled={!count} onPress={() => void submit()} />}
    </View>
  );
}

const styles = StyleSheet.create({
  beat: { gap: space.lg },
  message: { gap: space.sm },
  banner: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md,
    borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, ...shadow.button,
  },
  icon: { width: 36, height: 36, borderRadius: 9 },
  bannerText: { flex: 1, gap: 1 },
  bannerHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  group: { gap: space.sm },
  evidence: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  seal: { width: 40, height: 40, borderRadius: radius.round, alignItems: 'center', justifyContent: 'center' },
  // Set straight on the paper, in the column the title stands in: a row of text, not a box.
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs },
  divided: { borderTopWidth: StyleSheet.hairlineWidth },
  grow: { flex: 1 },
  // Out by the button's own padding, so its words start where the text above does.
  link: { alignSelf: 'flex-start', marginLeft: -space.xs },
  note: { textAlign: 'center' },
  pressed: { opacity: 0.6 },
});

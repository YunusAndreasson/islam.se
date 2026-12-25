import { useIsFocused } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { FirstRunButton } from '@/components/intro/FirstRunButton';
import { DisclosureGroup } from '@/components/settings/DisclosureGroup';
import { ChoiceRow } from '@/components/settings/ChoiceRow';
import { ReminderRecovery } from '@/components/settings/ReminderRecovery';
import { SettingSection } from '@/components/settings/SettingSection';
import { Toggle } from '@/components/settings/Toggle';
import { type SettingsColors, useSettingsColors } from '@/components/settings/theme';
import { Icon } from '@/components/ui/Icon';
import { SettingsHeader } from '@/components/settings/SettingsHeader';
import { HAS_ADHAN_AUDIO, useAdhanPreview } from '@/lib/adhan-audio';
import { ANALYTICS_EVENTS, analytics } from '@/lib/analytics';
import { notificationSettingChanges } from '@/lib/analytics/properties';
import { useAlarmStatus } from '@/lib/fajr-alarm';
import { formatShortDate } from '@/lib/hijri';
import { useLocation } from '@/lib/location/context';
import {
  alertsPerDay,
  lastScheduledReminder,
  nextAlertAt,
  NOTIFY_PRAYERS,
  type NotifyPrayerKey,
  reminderChannelBlocked,
  syncPrayerNotifications,
} from '@/lib/notifications';
import { useRemindersFailed } from '@/lib/reminder-failure';
import { useExactAlarmPermission, useNotificationPermission } from '@/lib/notifications-permission';
import { formatTime, PRAYER_LABELS, PRAYER_SWEDISH_NAMES } from '@/lib/prayer-times';
import { relativeDayLabel } from '@/lib/relative-day';
import { useSettingsClock } from '@/lib/settings/useSettingsClock';
import { useSettings } from '@/lib/settings/context';
import {
  SOUND_OPTIONS,
  commonPrayerLead,
  commonSound,
  leadLabel,
  leadOptions as LEAD_OPTIONS,
  mixedPrayerLead,
  setAllPrayerLeads,
  setAllSounds,
  soundLabel,
  sunriseLeadLabel,
  sunriseLeadOptions as SUNRISE_LEAD_OPTIONS,
} from '@/lib/settings/options';
import type { NotificationSettings, NotificationSoundKey } from '@/lib/settings/types';
import { useAnnouncement } from '@/lib/useAnnouncement';
import { startOfZoneDay } from '@/lib/zone-time';
import {
  openBatteryOptimizationSettings,
  openExactAlarmSettings,
  openNotificationSettings,
  systemNotifications,
} from '@/lib/system-settings';
import { space, type } from '@/theme/tokens';

type PatchNotifications = (change: (prev: NotificationSettings) => Partial<NotificationSettings>) => void;

export default function Notiser() {
  const { settings, update, settingsReady } = useSettings();
  const colors = useSettingsColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const n = settings.notifications;

  // Every control writes through this, so the nested records are never mutated in place
  // (they are shared with DEFAULT_SETTINGS until a reset clones them). It is also the one
  // place every change here passes, so it is where Notification Settings Changed is sent:
  // which setting, for which prayer, and the new on/off, minutes or sound. Nothing else.
  //
  // A FUNCTION of the record it changes, never a record built from this render's copy: when
  // the saved settings could not be read at launch, the edit is held and replayed over them
  // once they can be (lib/settings/context). A whole record would replace them with defaults
  // and switch the reader's reminders off.
  const patch: PatchNotifications = (change) => {
    for (const changed of notificationSettingChanges(n, { ...n, ...change(n) })) {
      void analytics.track(ANALYTICS_EVENTS.NOTIFICATION_SETTINGS_CHANGED, { ...changed });
    }
    update((prev) => ({ notifications: { ...prev.notifications, ...change(prev.notifications) } }));
  };

  const mixedLead = mixedPrayerLead(n);
  const sharedSound = commonSound(n);

  // Every control on this screen configures something the reader cannot see happen: the
  // scheduling runs in a root-level effect, sounds cannot be previewed, and the summaries
  // only echo the settings back. So the screen says the one fact that closes the loop —
  // when the next reminder actually arrives. It moves the moment a lead or a toggle
  // moves, which is what makes those controls judgeable at all. Ticked by the minute
  // while focused (same reason as the Inställningar preview: a screen left open must not
  // go on naming a time that has passed), and paused off-focus.
  const { coords } = useLocation();
  const isFocused = useIsFocused();
  // The OS's answer, not just our own switch. Without it this line names a precise arrival
  // time in the one state where nothing is scheduled at all: the toggle is on, the reader
  // refused the system prompt, syncPrayerNotifications bails at its permission check — and
  // the status line would go on promising a reminder that can never come, which is the
  // exact lie it exists to remove.
  const { blocked, permission, setEnabled } = useNotificationPermission(isFocused, true);
  // On, but the phone has never been asked, as after a move to a new one. Its settings have no
  // switch for the app yet, so the question itself is the way out.
  const unasked = n.enabled && permission === 'undetermined';
  const failed = useRemindersFailed();
  const now = useSettingsClock(isFocused).getTime();
  const { confirmed, remaining, issue } = useAlarmStatus();
  // Two answers only the OS has: whether Android's own settings silence the reminders, and
  // how far ahead iOS holds them. Read again whenever the clock ticks, which also covers
  // coming back from those settings, and once more a moment after a change, because the
  // scheduling pass it starts in the root has not landed yet on the first read.
  const [muted, setMuted] = useState(false);
  const [until, setUntil] = useState<Date | null>(null);
  useEffect(() => {
    if (!isFocused) return;
    let alive = true;
    const read = async () => {
      const [channel, last] = await Promise.all([reminderChannelBlocked(settings), lastScheduledReminder()]);
      if (!alive) return;
      setMuted(channel);
      setUntil(last);
    };
    void read();
    const settled = setTimeout(() => void read(), 1000);
    return () => { alive = false; clearTimeout(settled); };
  }, [isFocused, now, settings]);
  const nextReminder = useMemo(() => {
    if (unasked) return `Telefonen har inte fått frågan om ${systemNotifications().toLowerCase()} får visas.`;
    if (blocked) return `${systemNotifications()} är avstängda för islam.se.`;
    if (!n.enabled) return null;
    if (muted) return 'Påminnelser stoppas av telefonens inställningar.';
    // Two different silences, told apart before they are described. Every slot switched
    // off is a choice the reader made and can see in the toggles below; no COMPUTABLE
    // time (Kiruna in June with polarCircleResolution 'unresolved', where Fajr and ʿIshāʾ
    // have no solution) is the app failing to find one, and saying "inga påminnelser är
    // påslagna" to someone looking at switches that are visibly on would be nonsense.
    if (alertsPerDay(settings.notifications) === 0) {
      return 'Inga påminnelser valda';
    }
    if (failed) return 'Påminnelserna kunde inte ställas in.';
    if (n.prayers.fajr && (issue === 'unknown' || remaining?.length)) {
      return 'Kontrollera Fajr-larmet. Tills dess kan påminnelsen om Fajr utebli.';
    }
    const next = nextAlertAt(coords, settings, now, confirmed);
    if (!next && confirmed.some(a => a.at > now && n.prayers.fajr && a.at === a.fajr - n.lead.fajr * 60000)) return 'Fajr-larmet ersätter påminnelsen vid samma tid.';
    if (!next) return 'Ingen bönetid går att räkna ut för det närmaste dygnet.';
    // The clock time is the REMINDER's, so the sentence says so and names what it is for:
    // "Fajr 06:02" with a ten-minute lead reads as the time of Fajr. Sunrise is named as the
    // row that controls it and the alert itself are, never as "Shurūq".
    const what =
      next.key === 'lastThird' ? 'när nattens sista tredjedel börjar'
        : next.key === 'sunrise' ? (n.lead.sunrise > 0 ? 'innan Fajr-tiden slutar' : 'när Fajr-tiden slutar')
          : `för ${PRAYER_LABELS[next.key]}`;
    const days = Math.round(
      (startOfZoneDay(next.fireAt.getTime()) - startOfZoneDay(now)) / 86_400_000,
    );
    return `Nästa påminnelse ${relativeDayLabel(days)} ${formatTime(next.fireAt)}, ${what}`;
  }, [unasked, blocked, muted, failed, coords, settings, now, confirmed, remaining, issue, n]);

  useAnnouncement(isFocused ? nextReminder : null);
  // With no reminders coming, a row that stands on promises one. The rows are only drawn off:
  // the reader's own choices are kept, and come back with the main switch.
  const inactive = blocked || !n.enabled;

  return (
    <View style={styles.screen}>
      <SettingsHeader title="Påminnelser" />
      <ScrollView contentContainerStyle={styles.content}>
        <SettingSection>
          <Toggle label="Påminn om bönetider" value={n.enabled}
            disabled={!settingsReady || (blocked && !n.enabled)}
            onValueChange={(value) => void setEnabled(value, 'settings')} />
          {nextReminder && (
            <Text style={styles.status} accessibilityLiveRegion="polite">{nextReminder}</Text>
          )}
          {n.enabled && !blocked && !failed && until && (
            <Text style={styles.until}>
              Påminnelserna är inställda till och med {formatShortDate(until)} och fylls på när du öppnar appen.
            </Text>
          )}
          {isFocused && settingsReady && <ReminderRecovery now={now} blocked={!unasked && (blocked || (n.enabled && muted))} />}
          {unasked && <View style={styles.recovery}>
            <FirstRunButton label={`Tillåt ${systemNotifications().toLowerCase()}`} onPress={() => void setEnabled(true, 'settings')} />
          </View>}
          {n.enabled && !blocked && !muted && failed && <View style={styles.recovery}>
            <FirstRunButton label="Försök igen" onPress={() => void syncPrayerNotifications(coords, settings, true)} />
          </View>}
        </SettingSection>

        {!blocked && <SettingSection title="Alla fem bönerna">
          <ChoiceRow label="Tid" options={LEAD_OPTIONS(commonPrayerLead(n))}
            value={mixedLead ? null : String(commonPrayerLead(n))}
            onChange={(minutes) => patch((prev) => ({ lead: setAllPrayerLeads(prev.lead, Number(minutes)) }))} />
          <ChoiceRow label="Ljud" divider options={SOUND_OPTIONS} value={sharedSound}
            onChange={(sound) => patch((prev) => ({ sound: setAllSounds(prev.sound, sound) }))} />
          {HAS_ADHAN_AUDIO ? <AdhanPreviewRow styles={styles} colors={colors} /> : null}
        </SettingSection>}

        <SettingSection title="Bön för bön">
          {NOTIFY_PRAYERS.map((key, index) => (
            <PrayerAlertGroup
              divider={index > 0}
              key={key}
              inactive={inactive}
              prayerKey={key}
              notifications={n}
              onPatch={patch}
            />
          ))}
        </SettingSection>

        {!blocked && <SettingSection
          title="Övriga påminnelser"
          // iOS holds a fixed number of notifications, so there every extra one costs days.
          footnote={'Fajr-tiden slutar vid soluppgången (Shurūq).' + (Platform.OS === 'ios'
            ? ' Ju fler påminnelser du har, desto färre dagar framåt får de plats.' : '')}
        >
          <DisclosureGroup
            title="Fajr-tiden slutar"
            summary={
              n.fajrWindowEnd && !inactive
                ? `${sunriseLeadLabel(n.lead.sunrise)}\u00a0· ${soundLabel(n.sound.sunrise)}`
                : ''
            }
            toggle={{
              disabled: inactive, value: !inactive && n.fajrWindowEnd,
              label: 'Påminnelse om att Fajr-tiden slutar',
              onValueChange: (fajrWindowEnd) => patch(() => ({ fajrWindowEnd })),
            }}
          >
            <ChoiceRow label="Tid"
              options={SUNRISE_LEAD_OPTIONS(n.lead.sunrise)}
              value={String(n.lead.sunrise)}
              onChange={(minutes) =>
                patch((prev) => ({ lead: { ...prev.lead, sunrise: Number(minutes) } }))
              }
            />
            <ChoiceRow label="Ljud" divider
              options={SOUND_OPTIONS}
              value={n.sound.sunrise}
              onChange={(sound) => patch((prev) => ({ sound: { ...prev.sound, sunrise: sound } }))}
            />
          </DisclosureGroup>
          <DisclosureGroup
            divider
            title="Nattens sista tredjedel"
            // No lead list: this one fires exactly when the time comes in. See types.ts.
            summary={n.lastThird && !inactive ? soundLabel(n.lastThirdSound) : ''}
            toggle={{
              disabled: inactive, value: !inactive && n.lastThird,
              label: 'Påminnelse när nattens sista tredjedel börjar',
              onValueChange: (lastThird) => patch(() => ({ lastThird })),
            }}
          >
            <ChoiceRow label="Ljud"
              options={SOUND_OPTIONS}
              value={n.lastThirdSound}
              onChange={(lastThirdSound) => patch(() => ({ lastThirdSound }))}
            />
          </DisclosureGroup>
        </SettingSection>}

        <DeliveryTroubleshooting
          styles={styles}
          colors={colors}
          active={isFocused}
          alarmClock={n.alarmClock}
          onAlarmClockChange={(alarmClock) => patch(() => ({ alarmClock }))}
        />
      </ScrollView>
    </View>
  );
}

/**
 * Hear the adhan before committing to it.
 *
 * Every other control on this screen can be judged on the spot — a lead time moves the
 * "Nästa påminnelse" line above, a toggle changes what a summary says. The sound picker
 * could not: the reader chose a NAME and found out what it meant days later, at Fajr, in
 * the dark. Auditioning it is the smallest thing that closes that loop.
 *
 * Placed once, under the "Alla fem bönerna" sound list rather than beside each of the four
 * pickers: there is one adhan file in the build, so four buttons would offer the same
 * thirty seconds four times.
 *
 * Renders NOTHING when the build carries no adhan — which is every build until an audio
 * file ships. A disabled play button would be a promise of a feature that is not there.
 */
function AdhanPreviewRow({
  styles,
  colors,
}: {
  styles: ReturnType<typeof makeStyles>;
  colors: SettingsColors;
}) {
  const { available, playing, toggle } = useAdhanPreview();
  // Belt and braces: the call site already gates on HAS_ADHAN_AUDIO, so this only fires if
  // someone renders the row directly.
  if (!available) return null;
  return (
    <Pressable
      onPress={toggle}
      accessibilityRole="button"
      accessibilityLabel={playing ? 'Stoppa uppspelningen av adhan' : 'Lyssna på adhan'}
      style={({ pressed }) => [styles.row, styles.rowDivider, pressed && styles.rowPressed]}
    >
      <Text style={styles.rowAction}>{playing ? 'Stoppa' : 'Lyssna på adhan'}</Text>
      <Icon name={playing ? 'stop' : 'play'} size={18} color={colors.accent} />
    </Pressable>
  );
}

/**
 * The Android settings that silently stop a correctly scheduled alert, and the one way the
 * app can push back.
 *
 * Everything else on this screen configures what the app does. This configures what the OS
 * is allowed to do with it, and it is here because on Android the app can be blameless and
 * still fail: a channel muted from the notification shade leaves the permission granted and
 * every switch above on, and an OEM battery manager drops exact alarms for an app the
 * reader — by design, this being a notification they rely on — rarely opens.
 *
 * Neither is fixable from inside the app; both are one tap away in the OS, and until now
 * there was nothing in the app that pointed at either. Android-only because iOS has neither
 * mechanism, and an iOS reader shown a "battery optimisation" link would be sent looking for
 * a setting that does not exist.
 */
function DeliveryTroubleshooting({
  styles,
  colors,
  active,
  alarmClock,
  onAlarmClockChange,
}: {
  styles: ReturnType<typeof makeStyles>;
  colors: SettingsColors;
  active: boolean;
  alarmClock: boolean;
  onAlarmClockChange: (alarmClock: boolean) => void;
}) {
  const exact = useExactAlarmPermission(active && Platform.OS === 'android');
  if (Platform.OS !== 'android') return null;
  // Without the exact-alarm permission no alert is exact, alarm clock or not — so the switch
  // would promise something it cannot do. Offer the way to the permission instead. In
  // practice this is Android 12/12L after a revoke: 13+ grants it for good to this app.
  const denied = exact === 'denied';
  return (
    <SettingSection
      title="Om påminnelser uteblir"
      footnote={
        denied
          ? 'Utan tillåtelse för alarm kan påminnelserna komma flera minuter för sent.'
          : undefined
      }
    >
      <Pressable
        onPress={openNotificationSettings}
        accessibilityRole="button"
        accessibilityLabel="Öppna telefonens aviseringar för islam.se"
        style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      >
        <Text style={styles.rowAction}>Aviseringar</Text>
        <Icon name="externalLink" size={18} color={colors.accent} />
      </Pressable>
      <Pressable
        onPress={openBatteryOptimizationSettings}
        accessibilityRole="button"
        accessibilityLabel="Öppna Androids batterioptimering"
        style={({ pressed }) => [styles.row, styles.rowDivider, pressed && styles.rowPressed]}
      >
        <Text style={styles.rowAction}>Batterioptimering</Text>
        <Icon name="externalLink" size={18} color={colors.accent} />
      </Pressable>
      {denied ? (
        <Pressable
          onPress={openExactAlarmSettings}
          accessibilityRole="button"
          accessibilityLabel="Öppna Androids inställning för alarm och påminnelser"
          style={({ pressed }) => [styles.row, styles.rowDivider, pressed && styles.rowPressed]}
        >
          <Text style={styles.rowAction}>Alarm och påminnelser</Text>
          <Icon name="externalLink" size={18} color={colors.accent} />
        </Pressable>
      ) : (
        // Opt-in because its price lands outside this app: see NotificationSettings.alarmClock.
        <Toggle
          label="Skicka påminnelser som alarm"
          description="Säkrare om telefonen håller inne dem. De visas då som nästa alarm och kan avsluta Stör ej."
          value={alarmClock}
          onValueChange={onAlarmClockChange}
          divider
        />
      )}
    </SettingSection>
  );
}

/** One prayer's alert: the switch on the row, its heads-up and sound behind the chevron.
 *
 *  The switch used to live INSIDE the fold, labelled "Påminnelse" — so a collapsed row
 *  said "Av" and gave you no way to change it without expanding first. The Swedish name
 *  ("Gryningsbönen") was that inner toggle's description; it now rides on the switch's own
 *  spoken label, which is the only place it was ever doing work. */
function PrayerAlertGroup({
  inactive, divider, prayerKey,
  notifications: n,
  onPatch,
}: {
  inactive: boolean; divider: boolean; prayerKey: NotifyPrayerKey;
  notifications: NotificationSettings;
  onPatch: PatchNotifications;
}) {
  const on = !inactive && n.prayers[prayerKey];
  // Only what sets the prayers apart: a shared time or sound stands once, in the card above.
  const detail = [
    mixedPrayerLead(n) && leadLabel(n.lead[prayerKey]),
    commonSound(n) === null && soundLabel(n.sound[prayerKey]),
  ].filter(Boolean).join('\u00a0· ');
  return (
    <DisclosureGroup
      divider={divider}
      title={PRAYER_LABELS[prayerKey]}
      // Nothing to say when it is off: the switch beside it already says so, and "Av"
      // under a visibly-off switch is the same word twice.
      summary={on ? detail : ''}
      toggle={{
        disabled: inactive, value: on,
        label: `Påminnelse för ${PRAYER_LABELS[prayerKey]}. ${PRAYER_SWEDISH_NAMES[prayerKey]}`,
        onValueChange: (value) => onPatch((prev) => ({ prayers: { ...prev.prayers, [prayerKey]: value } })),
      }}
    >
      <ChoiceRow label="Tid"
        options={LEAD_OPTIONS(n.lead[prayerKey])}
        value={String(n.lead[prayerKey])}
        onChange={(minutes) =>
          onPatch((prev) => ({ lead: { ...prev.lead, [prayerKey]: Number(minutes) } }))
        }
      />
      <ChoiceRow label="Ljud" divider
        options={SOUND_OPTIONS}
        value={n.sound[prayerKey]}
        onChange={(sound: NotificationSoundKey) =>
          onPatch((prev) => ({ sound: { ...prev.sound, [prayerKey]: sound } }))
        }
      />
    </DisclosureGroup>
  );
}

function makeStyles(colors: SettingsColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    content: { padding: space.lg, paddingBottom: space.xxxl + space.lg },
    status: { ...type.callout, color: colors.textMuted, paddingHorizontal: space.lg, paddingBottom: space.md },
    recovery: { paddingHorizontal: space.lg, paddingBottom: space.lg, alignItems: 'flex-start' },
    until: { ...type.caption, color: colors.textMuted, paddingHorizontal: space.lg, paddingBottom: space.md },
    // Same metrics as the action rows on Inställningar — these lead out of the app in
    // exactly the same way, and should not look like a different kind of control.
    row: {
      minHeight: 48,
      paddingVertical: space.sm,
      paddingHorizontal: space.lg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: space.md,
    },
    rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
    rowPressed: { opacity: 0.6 },
    rowAction: { ...type.body, color: colors.accent, flexShrink: 0 },
  });
}

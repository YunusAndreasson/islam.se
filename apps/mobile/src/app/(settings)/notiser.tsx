import { useIsFocused } from 'expo-router';
import { useMemo } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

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
import { useLocation } from '@/lib/location/context';
import { alertsPerDay, nextAlertAt, NOTIFY_PRAYERS, type NotifyPrayerKey } from '@/lib/notifications';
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
import { startOfZoneDay } from '@/lib/zone-time';
import {
  openBatteryOptimizationSettings,
  openExactAlarmSettings,
  openNotificationSettings,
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
  const { blocked, setEnabled } = useNotificationPermission(isFocused, true);
  const now = useSettingsClock(isFocused).getTime();
  const { confirmed, remaining, issue } = useAlarmStatus();
  const nextReminder = useMemo(() => {
    if (blocked) return 'Notiser är avstängda för islam.se.';
    if (!n.enabled) return null;
    // Two different silences, told apart before they are described. Every slot switched
    // off is a choice the reader made and can see in the toggles below; no COMPUTABLE
    // time (Kiruna in June with polarCircleResolution 'unresolved', where Fajr and ʿIshāʾ
    // have no solution) is the app failing to find one, and saying "inga påminnelser är
    // påslagna" to someone looking at switches that are visibly on would be nonsense.
    if (alertsPerDay(settings.notifications) === 0) {
      return 'Inga påminnelser valda';
    }
    if (n.prayers.fajr && (issue === 'unknown' || remaining?.length)) {
      return 'Kontrollera Fajr-larmet. Påminnelsen kan inte bekräftas.';
    }
    const next = nextAlertAt(coords, settings, now, confirmed);
    if (!next && confirmed.some(a => a.at > now && n.prayers.fajr && a.at === a.fajr - n.lead.fajr * 60000)) return 'Fajr-larmet ersätter påminnelsen vid samma tid.';
    if (!next) return 'Ingen beräknad tid nästa dygn.';
    const label =
      next.key === 'lastThird'
        ? 'Nattens sista tredjedel'
        : // NOT PRAYER_LABELS['sunrise'] — that is "Shurūq", a word this screen never uses:
          // the section controlling it is titled "Fajr-fönstret" and the alert the OS will
          // show reads "Fajr-tiden slutar". A status line naming something the reader
          // cannot map back to a control is not closing the loop.
          next.key === 'sunrise'
          ? 'Fajr-fönstret'
          : PRAYER_LABELS[next.key];
    const days = Math.round(
      (startOfZoneDay(next.fireAt.getTime()) - startOfZoneDay(now)) / 86_400_000,
    );
    return `Nästa · ${label} ${formatTime(next.fireAt)} ${relativeDayLabel(days)}`;
  }, [blocked, coords, settings, now, confirmed, remaining, issue, n]);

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
          {isFocused && settingsReady && <ReminderRecovery now={now} blocked={blocked} />}
        </SettingSection>

        {!blocked && <SettingSection title="Gäller alla fem böner">
          <ChoiceRow label="Tid" options={LEAD_OPTIONS(commonPrayerLead(n))}
            value={mixedLead ? null : String(commonPrayerLead(n))}
            onChange={(minutes) => patch((prev) => ({ lead: setAllPrayerLeads(prev.lead, Number(minutes)) }))} />
          <ChoiceRow label="Ljud" divider options={SOUND_OPTIONS} value={sharedSound}
            onChange={(sound) => patch((prev) => ({ sound: setAllSounds(prev.sound, sound) }))} />
          {HAS_ADHAN_AUDIO ? <AdhanPreviewRow styles={styles} colors={colors} /> : null}
        </SettingSection>}

        <SettingSection title="Varje bön">
          {NOTIFY_PRAYERS.map((key, index) => (
            <PrayerAlertGroup
              divider={index > 0}
              key={key}
              blocked={blocked}
              prayerKey={key}
              notifications={n}
              onPatch={patch}
            />
          ))}
        </SettingSection>

        {!blocked && <SettingSection
          title="Övriga påminnelser"
          footnote="Fajr slutar vid soluppgången (Shurūq). Fler påminnelser kan förkorta schemat."
        >
          <DisclosureGroup
            title="Fajr-fönstret slutar"
            summary={
              n.fajrWindowEnd
                ? `${sunriseLeadLabel(n.lead.sunrise)}\u00a0· ${soundLabel(n.sound.sunrise)}`
                : ''
            }
            toggle={{
              disabled: blocked, value: n.fajrWindowEnd,
              label: 'Påminnelse när Fajr-fönstret slutar. Vid soluppgången',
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
            summary={n.lastThird ? soundLabel(n.lastThirdSound) : ''}
            toggle={{
              disabled: blocked, value: n.lastThird,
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
 * Placed once, under the "Gäller alla" sound list rather than beside each of the four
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
      title="Leverans"
      footnote={
        denied
          ? 'Utan exakta alarm kan påminnelser bli flera minuter sena.'
          : undefined
      }
    >
      <Pressable
        onPress={openNotificationSettings}
        accessibilityRole="button"
        accessibilityLabel="Öppna Androids notisinställningar för appen"
        style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      >
        <Text style={styles.rowAction}>Notiskanaler</Text>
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
          label="Schemalägg som alarm"
          description="Visas som nästa alarm och kan avsluta Stör ej."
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
  blocked, divider, prayerKey,
  notifications: n,
  onPatch,
}: {
  blocked: boolean; divider: boolean; prayerKey: NotifyPrayerKey;
  notifications: NotificationSettings;
  onPatch: PatchNotifications;
}) {
  const on = n.prayers[prayerKey];
  return (
    <DisclosureGroup
      divider={divider}
      title={PRAYER_LABELS[prayerKey]}
      // Nothing to say when it is off: the switch beside it already says so, and "Av"
      // under a visibly-off switch is the same word twice.
      summary={on && !blocked ? `${leadLabel(n.lead[prayerKey])}\u00a0· ${soundLabel(n.sound[prayerKey])}` : ''}
      toggle={{
        disabled: blocked, value: !blocked && on,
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

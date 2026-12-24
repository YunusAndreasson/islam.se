import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useUpdates } from 'expo-updates';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  type TextStyle,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { NavRow } from '@/components/settings/NavRow';
import { SegmentedChoice } from '@/components/settings/SegmentedChoice';
import { Icon } from '@/components/ui/Icon';
import { PreviewStrip } from '@/components/settings/PreviewStrip';
import { SettingSection } from '@/components/settings/SettingSection';
import { Stepper } from '@/components/settings/Stepper';
import { type SettingsColors, useSettingsColors } from '@/components/settings/theme';
import { Toggle } from '@/components/settings/Toggle';
import { SettingsHeader } from '@/components/settings/SettingsHeader';
import { APP_VERSION, emailSupport, readStoreEnvironmentLabel } from '@/lib/about';
import { hapticSuccess } from '@/lib/haptics';
import { useIntro } from '@/lib/intro-context';
import { useLocation } from '@/lib/location/context';
import { useNotificationPermission } from '@/lib/notifications-permission';
import { useAnnouncement } from '@/lib/useAnnouncement';
import { alarmKit, useAlarmStatus } from '@/lib/fajr-alarm';
import { formatShortDate } from '@/lib/hijri';
import { formatTime } from '@/lib/prayer-times';
import { useSettingsClock } from '@/lib/settings/useSettingsClock';
import { useSettings } from '@/lib/settings/context';
import { usePrayerPreview } from '@/lib/settings/usePrayerPreview';
import {
  HIJRI_OFFSET_MAX,
  HIJRI_OFFSET_MIN,
  isDefaultSettings,
} from '@/lib/settings/types';
import {
  calculationSummary,
  notificationSummary,
  signedDays,
  THEME_OPTIONS,
} from '@/lib/settings/options';
import {
  openNotificationSettings,
  openNotificationSettingsLabel,
  openSystemSettings,
  openSystemSettingsA11yLabel,
  openSystemSettingsLabel,
  systemNotifications,
} from '@/lib/system-settings';
import { radius, space, type } from '@/theme/tokens';

// A download can report progress several times. Only this line subscribes.
function PendingUpdateNotice({ style }: { style: TextStyle }) {
  const { isUpdatePending } = useUpdates();
  const notice = isUpdatePending ? 'En uppdatering är klar och används nästa gång appen startar.' : null;
  useAnnouncement(notice);
  return notice && <Text style={style} accessibilityLiveRegion="polite">{notice}</Text>;
}

export default function Installningar() {
  const router = useRouter();
  const { settings, loaded, update, reset } = useSettings();
  const { coords, label, source, permissionStatus, permissionBlocked, locationIsCached } = useLocation();
  const { replay } = useIntro();
  const colors = useSettingsColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const isFocused = useIsFocused();

  // »Testversion« in the colophon on a TestFlight build, so a tester's screenshot says which
  // build it came from. Async on iOS (StoreKit's AppTransaction), null everywhere else.
  const [storeLabel, setStoreLabel] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void readStoreEnvironmentLabel().then((next) => {
      if (live) setStoreLabel(next);
    });
    return () => {
      live = false;
    };
  }, []);

  // The moon calendar links directly to the Hijri adjustment.
  const { fokus } = useLocalSearchParams<{ fokus?: string }>();
  const scroller = useRef<ScrollViewInstance>(null);
  const focused = useRef(false);

  const now = useSettingsClock(isFocused);
  const alarm = useAlarmStatus();
  const wake = alarm.confirmed.find(row => row.at > now.getTime());
  const alarmValue = alarm.issue === 'failed' || alarm.issue === 'unknown' ? 'Kontrollera'
    : wake ? formatShortDate(new Date(wake.at)) + ' · ' + formatTime(new Date(wake.at))
    : settings.fajrAlarm.daily || alarm.issue ? 'Kontrollera' : 'Av';

  // The permission read, the status wording and the "asks the OS under the finger"
  // toggle all live in the shared hook — the introduction's notification step drives the
  // identical flow, and iOS's single lifetime prompt is not something to have two
  // implementations of. See lib/notifications-permission.
  const notifications = useNotificationPermission(isFocused);
  const onNotificationsToggle = (enabled: boolean): void => {
    void notifications.setEnabled(enabled, 'settings');
  };

  const confirmReset = (): void => {
    Alert.alert(
      'Återställ inställningarna?',
      `Vald ort, beräkning och alla andra val återgår till det ursprungliga. Påminnelser${alarmKit ? ' och Fajr-larm' : ''} stängs av.`,
      [
        { text: 'Avbryt', style: 'cancel' },
        {
          text: 'Återställ',
          style: 'destructive',
          onPress: () => {
            reset();
            hapticSuccess();
          },
        },
      ],
    );
  };

  // Today's times for the resolved location. Recomputes whenever a setting, the
  // location, or the date rolls over — this is how the user sees a setting "land".
  // Shared with the introduction's calculation step (lib/settings/usePrayerPreview).
  const preview = usePrayerPreview(coords, label, settings, now);

  // This screen is the Settings sheet over the map — a persistent ✕ dismisses it back.
  if (!loaded) {
    return (
      <View style={styles.screen}>
        <SettingsHeader title="Inställningar" root />
        <View style={styles.loading}>
          <ActivityIndicator color={colors.accent} />
        </View>
      </View>
    );
  }

  const gps = settings.locationMode === 'gps';
  const place = source === 'default' ? 'Stockholm · standard'
    : source === 'manual' ? label : locationIsCached ? `${label} · senast känd` : `${label} · GPS`;
  const denied = gps && permissionStatus === 'denied';
  const reminderValue = settings.notifications.enabled && !notifications.blocked
    ? notificationSummary(settings) : undefined;

  return (
    <View style={styles.screen}>
      <SettingsHeader title="Inställningar" root />
      <ScrollView ref={scroller} contentContainerStyle={styles.content}>
        <SettingSection title="Påminnelser">
          <Toggle label="Påminn om bönetider"
            description={notifications.blocked ? `${systemNotifications()} är avstängda för islam.se` : undefined}
            value={settings.notifications.enabled}
            disabled={notifications.blocked && !settings.notifications.enabled}
            onValueChange={onNotificationsToggle} />
          {notifications.blocked && (
            <NavRow divider variant="external" label={openNotificationSettingsLabel()}
              onPress={openNotificationSettings}
              accessibilityLabel={openSystemSettingsA11yLabel('notiser')} />
          )}
          <NavRow divider label="Tider och ljud" value={reminderValue}
            accessibilityLabel={reminderValue ? undefined : 'Tider och ljud: Av'}
            onPress={() => router.navigate('/(settings)/notiser')} />
          {alarmKit && <NavRow divider label="Fajr-larm" value={alarmValue}
            onPress={() => router.navigate('/(settings)/fajr')} />}
        </SettingSection>

        <SettingSection title="Bönetider">
          <NavRow label="Plats" value={place}
            description={denied ? 'Appen får inte använda din plats.' : undefined}
            onPress={() => router.navigate('/(settings)/byt-plats')} />
          {denied && permissionBlocked && (
            <NavRow divider variant="external" label={openSystemSettingsLabel()}
              onPress={openSystemSettings}
              accessibilityLabel={openSystemSettingsA11yLabel('plats')} />
          )}
          <NavRow divider label="Beräkning" value={calculationSummary(settings)}
            onPress={() => router.navigate('/(settings)/berakning')} />
          <PreviewStrip preview={preview} inline />
          <Toggle divider label="Nattens tider" value={settings.showNightTimes}
            onValueChange={(showNightTimes) => update({ showNightTimes })} />
        </SettingSection>

        <View onLayout={({ nativeEvent }) => {
          if (fokus !== 'appen' || focused.current || !scroller.current) return;
          focused.current = true;
          scroller.current.scrollTo({ y: Math.max(0, nativeEvent.layout.y - space.lg), animated: true });
        }}>
          <SettingSection title="Appen">
            <SegmentedChoice label="Tema" options={THEME_OPTIONS} value={settings.theme}
              onChange={(theme) => update({ theme })} />
            <Toggle divider label="Haptik" value={settings.haptics}
              onValueChange={(haptics) => update({ haptics })} />
            <Stepper divider label="Hijri-datum" detail={preview.hijri} value={settings.hijriOffset}
              min={HIJRI_OFFSET_MIN} max={HIJRI_OFFSET_MAX}
              format={signedDays}
              onChange={(hijriOffset) => update({ hijriOffset })} />
          </SettingSection>
        </View>

        <SettingSection title="Karta">
          <Toggle label="Moskéer" value={settings.showMosques}
            onValueChange={(showMosques) => update({ showMosques })} />
          <Toggle divider label="Gravkvarter" value={settings.showBurialGrounds}
            onValueChange={(showBurialGrounds) => update({ showBurialGrounds })} />
          <Toggle divider label="Qiblalinje" value={settings.showQibla}
            onValueChange={(showQibla) => update({ showQibla })} />
          <Toggle divider label="Månen" value={settings.showMoon}
            onValueChange={(showMoon) => update({ showMoon })} />
          <Toggle divider label="Väder" value={settings.showWeather}
            onValueChange={(showWeather) => update({ showWeather })} />
        </SettingSection>

        <SettingSection title="Hjälp och information">
          <NavRow label="Vanliga frågor" onPress={() => router.navigate('/(settings)/vanliga-fragor')} />
          <NavRow divider label="Mejla oss" variant="external" onPress={emailSupport} />
          <NavRow divider label="Om appen" onPress={() => router.navigate('/om')} />
          <NavRow divider label="Visa introduktionen igen" onPress={() => {
            replay();
            if (router.canDismiss()) router.dismissAll();
            router.dismissTo('/bonetider');
          }} />
        </SettingSection>

        {isDefaultSettings(settings) ? null : (
          <Pressable
            onPress={confirmReset}
            accessibilityRole="button"
            accessibilityLabel="Återställ inställningarna"
            style={({ pressed }) => [styles.resetButton, pressed && styles.rowPressed]}
          >
            <Icon name="settingsRestore" size={18} color={colors.textMuted} />
            <Text style={styles.resetLabel}>Återställ inställningarna</Text>
          </Pressable>
        )}

        <Text style={styles.colophon}>islam.se · Version {APP_VERSION}</Text>
        <PendingUpdateNotice style={styles.updateNotice} />
        {storeLabel && <Text style={styles.colophonSub}>{storeLabel}</Text>}
      </ScrollView>
    </View>
  );
}

function makeStyles(colors: SettingsColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    content: { paddingTop: space.sm, paddingHorizontal: space.lg, paddingBottom: space.xxxl + space.lg },

    rowPressed: { backgroundColor: colors.accentSoft },

    resetButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      alignSelf: 'center',
      gap: space.sm,
      minHeight: 48,
      paddingVertical: space.md,
      paddingHorizontal: space.lg,
      borderRadius: radius.md,
    },
    resetLabel: { ...type.body, color: colors.textMuted },

    // Centered, faintest ink, no card chrome — a paper-edge colophon. The palette's
    // faint tier (not an opacity over muted) so secondary text steps down the same
    // ladder here as everywhere else: ink → inkMuted → inkFaint.
    colophon: {
      ...type.micro,
      color: colors.textFaint,
      textAlign: 'center',
      marginTop: space.sm,
    },
    updateNotice: { ...type.caption, color: colors.textMuted, textAlign: 'center', marginTop: space.xs },
    colophonSub: {
      ...type.micro,
      color: colors.textFaint,
      textAlign: 'center',
      marginBottom: space.lg,
    },
  });
}

import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useUpdates } from 'expo-updates';
import { useMemo, useRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  type ScrollViewInstance,
  type TextStyle,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Button } from '@/components/ui/Button';
import { NavRow } from '@/components/settings/NavRow';
import { ChoiceRow } from '@/components/settings/ChoiceRow';
import { SettingSection } from '@/components/settings/SettingSection';
import { Stepper } from '@/components/settings/Stepper';
import { type SettingsColors, useSettingsColors } from '@/components/settings/theme';
import { Toggle } from '@/components/settings/Toggle';
import { SettingsHeader } from '@/components/settings/SettingsHeader';
import { emailSupport } from '@/lib/about';
import { hapticSuccess } from '@/lib/haptics';
import { useIntro } from '@/lib/intro-context';
import { useLocation } from '@/lib/location/context';
import { useNotificationPermission } from '@/lib/notifications-permission';
import { useAnnouncement } from '@/lib/useAnnouncement';
import { alarmKit, useAlarmStatus } from '@/lib/fajr-alarm';
import { formatHijri, formatShortDate } from '@/lib/hijri';
import { formatTime } from '@/lib/prayer-times';
import { useSettingsClock } from '@/lib/settings/useSettingsClock';
import { useSettings } from '@/lib/settings/context';
import { startOfZoneDay, zonePrayerDate } from '@/lib/zone-time';
import {
  HIJRI_OFFSET_MAX,
  HIJRI_OFFSET_MIN,
  isDefaultSettings,
} from '@/lib/settings/types';
import {
  calculationSummary,
  compactCalculationSummary,
  mapSummary,
  reminderTimeAndSound,
  signedDayOffset,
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
import { page, space, type } from '@/theme/tokens';

// A download can report progress several times. Only this line subscribes.
function PendingUpdateNotice({ style }: { style: TextStyle }) {
  const { isUpdatePending } = useUpdates();
  const notice = isUpdatePending ? 'En uppdatering är klar och används nästa gång appen startar.' : null;
  useAnnouncement(notice);
  return notice && <Text style={style} accessibilityLiveRegion="polite">{notice}</Text>;
}

function alarmSummary(at: number, now: Date): string {
  const date = new Date(at);
  const days = Math.round((startOfZoneDay(at) - startOfZoneDay(now.getTime())) / 86_400_000);
  const day = days === 0 ? 'I dag' : days === 1 ? 'I morgon' : formatShortDate(date);
  return `${day} · ${formatTime(date)}`;
}

export default function Installningar() {
  const router = useRouter();
  const { settings, loaded, update, reset } = useSettings();
  const { label, source, permissionStatus, permissionBlocked, locationIsCached } = useLocation();
  const { replay } = useIntro();
  const colors = useSettingsColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const isFocused = useIsFocused();

  // The moon calendar links directly to the Hijri adjustment.
  const { fokus } = useLocalSearchParams<{ fokus?: string }>();
  const scroller = useRef<ScrollViewInstance>(null);
  const focused = useRef(false);

  const now = useSettingsClock(isFocused);
  const alarm = useAlarmStatus();
  const wake = alarm.confirmed.find(row => row.at > now.getTime());
  const alarmValue = alarm.issue === 'failed' || alarm.issue === 'unknown' ? 'Kontrollera'
    : wake ? alarmSummary(wake.at, now)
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

  // This screen is the Settings sheet over the map — a persistent ✕ dismisses it back.
  if (!loaded) {
    return (
      <View style={styles.screen}>
        <View style={styles.content}><SettingsHeader title="Inställningar" root /></View>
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
  const hijri = formatHijri(zonePrayerDate(now.getTime()), settings.hijriOffset);

  return (
    <View style={styles.screen}>
      <ScrollView ref={scroller} contentContainerStyle={styles.content}>
        <SettingsHeader title="Inställningar" root />
        <SettingSection title="Påminnelser">
          <Toggle icon="notifications" label="Påminn om bönetider"
            description={notifications.blocked ? `${systemNotifications()} är avstängda för islam.se` : undefined}
            value={settings.notifications.enabled}
            disabled={notifications.blocked && !settings.notifications.enabled}
            onValueChange={onNotificationsToggle} />
          {notifications.blocked && (
            <NavRow divider variant="external" icon="settings" label={openNotificationSettingsLabel()}
              onPress={openNotificationSettings}
              accessibilityLabel={openSystemSettingsA11yLabel('notiser')} />
          )}
          <NavRow divider icon="sound" label="Tider och ljud" value={reminderTimeAndSound(settings)}
            onPress={() => router.navigate('/(settings)/notiser')} />
          {alarmKit && <NavRow divider icon="alarm" label="Fajr-larm" value={alarmValue}
            onPress={() => router.navigate('/(settings)/fajr')} />}
        </SettingSection>

        <SettingSection title="Bönetider">
          <NavRow icon="place" label="Plats" value={place}
            description={denied ? 'Appen får inte använda din plats.' : undefined}
            onPress={() => router.navigate('/(settings)/byt-plats')} />
          {denied && permissionBlocked && (
            <NavRow divider variant="external" icon="settings" label={openSystemSettingsLabel()}
              onPress={openSystemSettings}
              accessibilityLabel={openSystemSettingsA11yLabel('plats')} />
          )}
          <NavRow divider icon="calculation" label="Beräkning" value={compactCalculationSummary(settings)}
            accessibilityLabel={`Beräkning: ${calculationSummary(settings)}`}
            onPress={() => router.navigate('/(settings)/berakning')} />
          <Toggle divider icon="clearNight" label="Nattens tider" value={settings.showNightTimes}
            onValueChange={(showNightTimes) => update({ showNightTimes })} />
        </SettingSection>

        <View onLayout={({ nativeEvent }) => {
          if (fokus !== 'appen' || focused.current || !scroller.current) return;
          focused.current = true;
          scroller.current.scrollTo({ y: Math.max(0, nativeEvent.layout.y - space.lg), animated: true });
        }}>
          <SettingSection title="Appen">
            <ChoiceRow icon="appearance" label="Tema" options={THEME_OPTIONS} value={settings.theme}
              onChange={(theme) => update({ theme })} />
            <Toggle divider icon="haptics" label="Haptik" value={settings.haptics}
              onValueChange={(haptics) => update({ haptics })} />
            <Stepper divider icon="calendar" label="Hijri-datum" detail={hijri} value={settings.hijriOffset}
              min={HIJRI_OFFSET_MIN} max={HIJRI_OFFSET_MAX}
              format={signedDayOffset} formatSpoken={signedDays}
              onChange={(hijriOffset) => update({ hijriOffset })} />
            <NavRow divider icon="map" label="Karta" value={mapSummary(settings)}
              onPress={() => router.navigate('/(settings)/karta')} />
          </SettingSection>
        </View>

        <SettingSection title="Hjälp och information">
          <NavRow icon="help" label="Vanliga frågor" onPress={() => router.navigate('/(settings)/vanliga-fragor')} />
          <NavRow divider icon="email" label="Mejla oss" variant="external" tone="label" onPress={emailSupport} />
          <NavRow divider icon="info" label="Om appen" onPress={() => router.navigate('/om')} />
          <NavRow divider icon="replay" variant="action" tone="label" label="Visa introduktionen igen" onPress={() => {
            replay();
            if (router.canDismiss()) router.dismissAll();
            router.dismissTo('/bonetider');
          }} />
        </SettingSection>

        {isDefaultSettings(settings) ? null : (
          <Button tone="quiet" icon="settingsRestore" label="Återställ inställningarna" style={styles.reset} onPress={confirmReset} />
        )}

        <PendingUpdateNotice style={styles.updateNotice} />
      </ScrollView>
    </View>
  );
}

function makeStyles(colors: SettingsColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    content: page,

    reset: { alignSelf: 'center' },

    updateNotice: { ...type.caption, color: colors.textMuted, textAlign: 'center', marginTop: space.xs },
  });
}

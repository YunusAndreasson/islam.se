import { PreviewPhoto } from '@/components/intro/PreviewPhoto';
import { FirstRunButton } from '@/components/intro/FirstRunButton';
import { SettingsHeader } from './SettingsHeader';
import { useIsFocused, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { ModalBar } from '@/components/ui/ModalBar';
import { alarmKit, alarmPlan, leadOnDay, upcomingFajr, useAlarmStatus } from '@/lib/fajr-alarm';
import { formatShortDate } from '@/lib/hijri';
import { useLocation } from '@/lib/location/context';
import { syncPrayerNotifications } from '@/lib/notifications';
import { formatTime } from '@/lib/prayer-times';
import { useSettings } from '@/lib/settings/context';
import type { FajrAlarmSettings } from '@/lib/settings/types';
import { useSettingsClock } from '@/lib/settings/useSettingsClock';
import { mono, radius, space, type } from '@/theme/tokens';
import { NavRow } from './NavRow';
import { SettingSection } from './SettingSection';
import { Stepper } from './Stepper';
import { useSettingsColors } from './theme';
import { Toggle } from './Toggle';

const time = (at: number) => formatTime(new Date(at));
const date = (at: number) => formatShortDate(new Date(at));
const leadLabel = (n: number) => n ? n + ' min före' : 'Vid Fajr';

export function FajrAlarmScreen({ once = false, onContinue }: { once?: boolean; onContinue?: () => void }) {
  const c = useSettingsColors();
  const router = useRouter();
  const { settings, update, settingsReady } = useSettings();
  const { coords, label, locationReady } = useLocation();
  const now = useSettingsClock(useIsFocused()).getTime();
  const status = useAlarmStatus();
  const alarm = settings.fajrAlarm;
  const days = useMemo(() => upcomingFajr(coords, settings, now), [coords, settings, now]);
  const next = days[0];
  const exception = next && alarm.exception?.day === next.day ? alarm.exception : null;
  const [draft, setDraft] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const lead = draft ?? (once ? exception?.lead : null) ?? alarm.lead;
  const preview = once ? next : days.find(d => d.fajr - lead * 60000 > now &&
    (!alarm.daily || d.day !== alarm.exception?.day));
  const wake = preview ? preview.fajr - lead * 60000 : 0;
  const last = status.confirmed.at(-1);
  const consumed = !!next && status.consumed === next.day;
  const planned = alarmPlan(days, alarm, now).find(row => row.day !== status.consumed);
  const confirmed = status.confirmed.find(a => a.at === planned?.at);
  const scheduledLead = next ? leadOnDay(alarm, next.day) : null;
  const existing = next && scheduledLead !== null && next.fajr - scheduledLead * 60000 > now;
  const skipped = exception?.lead === null;
  const blocked = status.permission === 'denied';
  const unavailable = pending || !settingsReady || !locationReady;
  const changed = draft !== null && lead !== (once ? exception?.lead ?? alarm.lead : alarm.lead);
  const failed = status.issue === 'failed' || status.issue === 'unknown';
  const verified = status.verifiedFor === JSON.stringify(alarm) && !failed;
  const oldTime = status.remaining?.[0];
  const isSet = verified && !blocked && confirmed?.at === wake && !(once && (consumed || skipped));
  const confirmation = failed ? 'Larmet är inte bekräftat'
    : once && consumed ? 'Väckningstiden har passerat'
    : once && skipped && verified ? 'Nästa larm har hoppats över'
    : !verified && (skipped || status.confirmed.length || status.active) ? 'Kontrollerar larmet …'
    : isSet ? 'Larm inställt'
    : confirmed ? 'Nästa larm · ' + date(confirmed.at) + ' kl. ' + time(confirmed.at)
    : planned ? 'Larmet är inte bekräftat' : 'Inget larm inställt';
  const problem = error || (blocked ? 'Tillåt larm för islam.se i Inställningar på din iPhone.'
    : oldTime ? 'Det tidigare larmet kan fortfarande ringa ' + date(oldTime) + ' kl. ' + time(oldTime) + '.'
    : failed && (skipped || !alarm.daily && !alarm.exception) ? 'Larmet kan fortfarande ringa. Kontrollera igen.'
    : failed ? 'Larmet kunde inte bekräftas. Försök igen.'
    : !preview || status.issue === 'missing' ? 'Ingen beräknad Fajr-tid de närmaste 30 dagarna.'
    : once && consumed ? ''
    : wake <= now ? 'Den tiden har passerat. Välj en senare tid.'
    : status.issue === 'limited' ? 'Bara en del av larmen kunde ställas in.' : '');

  function save(change: Partial<FajrAlarmSettings>, enable = false) {
    if (!alarmKit || unavailable) return;
    setError('');
    setPending(true);
    void apply(change, enable).catch(() => {
      setError('Kunde inte aktivera larmet. Försök igen.');
    }).finally(() => setPending(false));
  }

  async function apply(change: Partial<FajrAlarmSettings>, enable: boolean) {
    if (!alarmKit) return;
    if (enable && status.permission !== 'authorized' && !await alarmKit.authorize()) {
      await syncPrayerNotifications(coords, settings);
      return;
    }
    if (enable && once && (!wake || wake <= Date.now())) {
      setError('Den tiden har passerat.');
      return;
    }
    update(prev => ({ fajrAlarm: { ...prev.fajrAlarm, ...change } }));
    setDraft(null);
  }

  if (!alarmKit) return (
    <View style={styles.content}>
      <SettingsHeader title="Fajr-larm" />
      <Text style={[type.body, { color: c.textMuted }]}>Fajr-larm är inte tillgängligt på den här enheten.</Text>
    </View>
  );
  const saveOnce = () => { if (next) save({ exception: { day: next.day, lead } }, true); };
  const action = once ? (!existing ? 'Väck mig till Fajr' : 'Ändra bara denna gång')
    : alarm.daily ? 'Spara tid' : 'Spara tid utan att aktivera';
  const showAction = (changed || (once && !existing && !skipped)) && !blocked && !(once && consumed);
  const disabled = unavailable || !wake || wake <= now;
  const regular = !once && alarm.daily && !!exception;
  const wakeLabel = changed ? 'Förhandsvisning' : regular ? 'Ordinarie tid' : 'Väckning';
  const prayerTime = preview && date(wake) !== date(preview.fajr)
    ? date(preview.fajr) + ' kl. ' + time(preview.fajr)
    : preview && time(preview.fajr);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {onContinue ? null : once ? <ModalBar variant="close" fallback="/bonetider" /> : <SettingsHeader title="Fajr-larm" />}
      <ScrollView contentContainerStyle={styles.content}>
        {onContinue && <>
          <Text accessibilityRole="header" style={[type.introTitle, { color: c.text }]}>Vakna till Fajr</Text>
          <View style={{ overflow: 'hidden', borderRadius: radius.lg, aspectRatio: 2 }}>
            <PreviewPhoto scene="alarm" testID="alarm-preview-photo" />
          </View>
          <Text style={[type.body, { color: c.textMuted }]}>Larmet följer tiden för Fajr varje morgon. Du kan också ställa det upp till en timme tidigare.</Text>
        </>}
        <View style={styles.heading}>
          {once && <Text accessibilityRole="header" style={[type.title, { color: c.text }]}>Nästa Fajr</Text>}
          <Text style={[type.body, { color: c.textMuted }]}>{label}{wake ? ' · ' + date(wake) : ''}</Text>
        </View>

        <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
          <View style={styles.hero}>
            <View style={styles.line}>
              <Icon name="alarm" size={16} color={c.accent} />
              <Text style={[type.label, mono, styles.center, { color: c.accent }]}>
                {wakeLabel}{prayerTime && lead > 0 ? ' · Fajr ' + prayerTime : ''}
              </Text>
            </View>
            <Text adjustsFontSizeToFit numberOfLines={1} style={[styles.time, { color: c.text }]}>
              {wake ? time(wake) : '–'}
            </Text>
            <View style={[styles.line, styles.status, { backgroundColor: isSet ? c.highlightSoft : c.accentSoft }]}>
              {isSet && <Icon name="checkCircle" size={16} color={c.highlightText} />}
              <Text style={[type.label, styles.center, { color: isSet ? c.text : c.onAccentSoft }]}
                accessibilityLiveRegion="polite">
                {confirmation}
              </Text>
            </View>
          </View>
          <Stepper label="Väck mig" min={0} max={60} step={5} value={lead} format={leadLabel}
            divider onChange={value => { setError(''); setDraft(value); }} />
          {!onContinue && !once && <Toggle divider label="Varje dag" value={alarm.daily}
            disabled={unavailable || (!alarm.daily && (blocked || !preview))}
            onValueChange={daily => save({ daily, lead, exception: daily ? alarm.exception : null }, daily)} />}
        </View>

        {!!problem && (
          <View style={[styles.notice, { backgroundColor: c.highlightSoft }]}>
            <Icon name="errorOutline" size={20} color={c.highlightText} />
            <Text accessibilityRole="alert" style={[type.body, { flex: 1, color: c.text }]}>{problem}</Text>
          </View>
        )}
        {blocked && <NavRow variant="external" label="Öppna Inställningar" onPress={() => void Linking.openSettings()} />}
        {failed && <NavRow variant="action" label="Försök igen" onPress={() => void syncPrayerNotifications(coords, settings)} />}
        {!onContinue && showAction && (
          <Pressable accessibilityRole="button" disabled={disabled}
            accessibilityState={{ disabled, busy: pending }}
            onPress={once ? saveOnce : () => save({ lead })}
            style={({ pressed }) => [styles.primary, { backgroundColor: c.accent, opacity: pressed || disabled ? 0.5 : 1 }]}>
            <Text style={[type.bodyStrong, styles.center, { color: c.onAccent }]}>{action}</Text>
          </Pressable>
        )}
        <Text style={[type.caption, styles.note, { color: c.textMuted }]}>
          Larmet ljuder även i tyst läge och när Fokus är aktiverat. Du kan snooza i 5 minuter.
        </Text>
        {once && status.active && !alarm.daily && alarm.exception && <NavRow variant="action"
          label="Stäng av pågående larm" onPress={() => save({ exception: null })} />}
        {once && <SettingSection>
          {alarm.daily && next && !consumed && (existing || skipped) && <NavRow variant="action" label={skipped ? 'Återställ larm' : 'Hoppa över nästa larm'}
            onPress={() => save({ exception: skipped ? null : { day: next.day, lead: null } }, skipped)} />}
          {exception && !consumed && !skipped && <NavRow variant="action" divider={alarm.daily}
            label={alarm.daily ? 'Använd ordinarie tid' : 'Ta bort larm'} onPress={() => save({ exception: null }, alarm.daily)} />}
          <NavRow label="Dagligt larm" value={alarm.daily ? leadLabel(alarm.lead) : 'Av'}
            divider={alarm.daily || !!exception} onPress={() => router.dismissTo('/(settings)/fajr')} />
        </SettingSection>}
        {!onContinue && !once && next && <SettingSection>
          <NavRow label="Nästa Fajr" value={date(next.fajr)} onPress={() => router.push('/fajr-larm')} />
        </SettingSection>}
        {!once && last && alarm.daily && !failed && (
          <Text style={[type.caption, { color: c.textMuted }]}>Larm inställda till och med {date(last.at)}. Öppna appen regelbundet för att fylla på med nya tider.</Text>
        )}
      </ScrollView>
      {onContinue && <View style={{ paddingHorizontal: space.xl }}>
        {alarm.daily && !changed ? <FirstRunButton filled label="Visa dagens bönetider" onPress={onContinue} /> :
          <FirstRunButton filled label={alarm.daily ? 'Spara tid' : 'Aktivera Fajr-larm'}
            disabled={unavailable || blocked || !preview} onPress={() => save({ daily: true, lead }, true)} />}
      </View>}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.lg, paddingBottom: space.xxxl + space.xl, gap: space.md },
  heading: { gap: space.xs },
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  hero: { alignItems: 'center', padding: space.lg, gap: space.xs },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  status: {
    marginTop: space.xs,
    borderRadius: radius.lg,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  notice: { flexDirection: 'row', gap: space.sm, padding: space.md, borderRadius: radius.md },
  note: { marginHorizontal: space.xs, marginBottom: space.sm },
  time: { ...type.readout, ...mono, letterSpacing: -1 },
  center: { textAlign: 'center', flexShrink: 1 },
  primary: { alignItems: 'center', justifyContent: 'center', minHeight: 50, borderRadius: radius.lg, padding: space.md },
});

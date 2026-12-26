import { SettingsHeader } from './SettingsHeader';
import { useIsFocused, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { ModalHeader, ModalSubtitle } from '@/components/ui/ModalHeader';
import { Notice } from '@/components/ui/Notice';
import { alarmKit, alarmPlan, leadOnDay, upcomingFajr, useAlarmStatus } from '@/lib/fajr-alarm';
import { formatShortDate, toHijri } from '@/lib/hijri';
import { useLocation } from '@/lib/location/context';
import { RAMADAN } from '@/lib/moon/month';
import { syncPrayerNotifications } from '@/lib/notifications';
import { formatTime } from '@/lib/prayer-times';
import { useSettings } from '@/lib/settings/context';
import type { FajrAlarmSettings } from '@/lib/settings/types';
import { useSettingsClock } from '@/lib/settings/useSettingsClock';
import { openSystemSettings, openSystemSettingsA11yLabel, openSystemSettingsLabel } from '@/lib/system-settings';
import { useAnnouncement } from '@/lib/useAnnouncement';
import { card, mono, space, subpage, type } from '@/theme/tokens';
import { NavRow } from './NavRow';
import { SettingSection } from './SettingSection';
import { Stepper } from './Stepper';
import { useSettingsColors } from './theme';
import { Toggle } from './Toggle';

const time = (at: number) => formatTime(new Date(at));
const date = (at: number) => formatShortDate(new Date(at));
const leadLabel = (n: number) => n ? `${n}\u00a0min innan` : 'Vid Fajr';
/** Minutes between two alarms' clock times, whatever their dates. */
function clockDrift(a: number, b: number) {
  const minutes = (at: number) => { const [h, m] = time(at).split(':').map(Number); return h! * 60 + m!; };
  const drift = Math.abs(minutes(a) - minutes(b));
  return Math.min(drift, 1440 - drift);
}

/** Shown in Ramaḍān beside an alarm that rings as the fast begins. */
const SUHUR_HINT = 'Fastan börjar vid Fajr. Ställ väckningen tidigare om du vill hinna äta suḥūr.';
function inRamadan(day: string, hijriOffset: number) {
  const [year, month, date] = day.split('-').map(Number);
  return toHijri(new Date(year!, month! - 1, date, 12), hijriOffset).month === RAMADAN;
}

export function FajrAlarmScreen({ once = false }: { once?: boolean }) {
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
  const confirmation = failed ? 'Osäkert om larmet ringer'
    : once && consumed ? 'Väckningstiden har passerat'
    : once && skipped && verified ? 'Nästa larm hoppas över'
    : !verified && (skipped || status.confirmed.length || status.active) ? 'Kontrollerar larmet…'
    : isSet ? 'Larm inställt'
    : confirmed ? 'Nästa larm · ' + date(confirmed.at) + ' kl. ' + time(confirmed.at)
    : planned ? 'Osäkert om larmet ringer' : once ? null : 'Inget larm inställt';
  const problem = error || (blocked ? 'Appen får inte ställa larm.'
    : oldTime ? 'Det tidigare larmet kan fortfarande ringa ' + date(oldTime) + ' kl. ' + time(oldTime) + '.'
    : failed && (skipped || !alarm.daily && !alarm.exception) ? 'Larmet kan fortfarande ringa. Kontrollera igen.'
    : failed ? 'Det gick inte att kontrollera larmet. Försök igen.'
    : !preview || status.issue === 'missing' ? 'Fajr går inte att räkna ut för de närmaste 30 dagarna.'
    : once && consumed ? ''
    : wake <= now ? 'Den tiden har passerat. Välj en senare tid.'
    : status.issue === 'limited' ? 'Larmet kunde bara ställas in för några av dagarna.' : '');
  useAnnouncement(problem || confirmation);

  function save(change: Partial<FajrAlarmSettings>, enable = false) {
    if (!alarmKit || unavailable) return;
    setError('');
    setPending(true);
    void apply(change, enable).catch(() => {
      setError('Det gick inte att slå på larmet. Försök igen.');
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
      <Text style={[type.body, { color: c.textMuted }]}>Fajr-larm är inte tillgängligt på den här telefonen.</Text>
    </View>
  );
  const saveOnce = () => { if (next) save({ exception: { day: next.day, lead } }, true); };
  const action = once ? (!existing ? 'Ställ in larm' : 'Spara bara den här gången')
    : alarm.daily ? 'Spara tiden' : 'Spara tiden, larmet är av';
  const showAction = (changed || (once && !existing && !skipped)) && !blocked && !(once && consumed);
  const regular = !once && alarm.daily && !!exception;
  const suhurAtRisk = !problem && lead === 0 && !!preview && !(once && (skipped || consumed)) &&
    inRamadan(preview.day, settings.hijriOffset);
  const wakeLabel = changed ? 'Förhandsvisning' : regular ? 'Ordinarie tid' : '';
  const prayerTime = preview && date(wake) !== date(preview.fajr)
    ? date(preview.fajr) + ' kl. ' + time(preview.fajr)
    : preview && time(preview.fajr);

  const place = <ModalSubtitle>{label}{wake ? ' · ' + date(wake) : ''}</ModalSubtitle>;

  return (
    <>
      {!once && <SettingsHeader title="Fajr-larm" />}
      {/* No view around it: the one-time sheet takes its height from this scroll view. */}
      <ScrollView style={{ backgroundColor: c.bg }} alwaysBounceVertical={!once}
        contentContainerStyle={[styles.content, once && styles.fitted]}>
        <View style={once && styles.sheetHeading}>
          {once ? <ModalHeader title="Nästa Fajr" subtitle={place} /> : place}
        </View>

        <View style={[card, { backgroundColor: c.card }]}>
          <View style={styles.hero}>
            {(wakeLabel || (prayerTime && lead > 0)) && (
              <Text style={[type.label, styles.center, { color: c.textMuted }]}>
                {[wakeLabel, prayerTime && lead > 0 ? 'Fajr ' + prayerTime : ''].filter(Boolean).join(' · ')}
              </Text>
            )}
            <Text adjustsFontSizeToFit numberOfLines={1} style={[styles.time, { color: c.text }]}>
              {wake ? time(wake) : '–'}
            </Text>
            {!problem && !!confirmation && (
              <Text style={[type.label, styles.center, { color: isSet ? c.accent : c.textMuted }]}
                accessibilityLiveRegion="polite">{confirmation}</Text>
            )}
          </View>
          <Stepper label="Väckning" min={0} max={60} step={5} value={lead} format={leadLabel}
            divider onChange={value => { setError(''); setDraft(value); }} />
          {!once && <Toggle divider label="Varje dag" value={alarm.daily}
            disabled={unavailable || (!alarm.daily && (blocked || !preview))}
            onValueChange={daily => save({ daily, lead, exception: daily ? alarm.exception : null }, daily)} />}
        </View>

        {!!problem && <Notice>{problem}</Notice>}
        {suhurAtRisk && (
          <Text style={[type.caption, styles.note, { color: c.textMuted }]}>{SUHUR_HINT}</Text>
        )}
        {blocked && <NavRow variant="external" label={openSystemSettingsLabel()}
          accessibilityLabel={openSystemSettingsA11yLabel('larm')} onPress={openSystemSettings} />}
        {failed && <NavRow variant="action" label="Försök igen" onPress={() => void syncPrayerNotifications(coords, settings)} />}
        {showAction && (
          <Button label={action} disabled={!wake || wake <= now || !settingsReady || !locationReady} busy={pending}
            onPress={once ? saveOnce : () => save({ lead })} />
        )}
        {!once && <Text style={[type.caption, styles.note, { color: c.textMuted }]}>
          Larmet hörs även i tyst läge och när ett fokus är på. Du kan snooza i 5 minuter.
        </Text>}
        {once && status.active && !alarm.daily && alarm.exception && <NavRow variant="action"
          label="Stäng av larmet som ringer" onPress={() => save({ exception: null })} />}
        {once && <SettingSection>
          {alarm.daily && next && !consumed && (existing || skipped) && <NavRow variant="action" label={skipped ? 'Låt nästa larm ringa' : 'Hoppa över nästa larm'}
            onPress={() => save({ exception: skipped ? null : { day: next.day, lead: null } }, skipped)} />}
          {exception && !consumed && !skipped && <NavRow variant="action" divider={alarm.daily}
            label={alarm.daily ? 'Använd ordinarie tid' : 'Ta bort larm'} onPress={() => save({ exception: null }, alarm.daily)} />}
          <NavRow label="Dagligt larm" value={alarm.daily ? leadLabel(alarm.lead) : 'Av'}
            divider={alarm.daily || !!exception} onPress={() => router.dismissTo('/(settings)/fajr')} />
        </SettingSection>}
        {!once && next && <SettingSection>
          <NavRow label="Nästa Fajr" value={date(next.fajr)} onPress={() => router.navigate('/fajr-larm')} />
        </SettingSection>}
        {!once && last && alarm.daily && !failed && (
          <Text style={[type.caption, { color: c.textMuted }]}>
            Larmen är inställda till och med {date(last.at)}
            {clockDrift(last.at, status.confirmed[0]!.at) >= 5 ? `, då kl. ${time(last.at)},` : ''} och fylls på när du öppnar appen.
          </Text>
        )}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  content: { ...subpage, gap: space.md },
  // The last group brings its own margin, and iOS adds the home indicator's space.
  fitted: { paddingTop: 0, paddingBottom: 0 },
  // With the column's own gap, 24 between the title block and the card.
  sheetHeading: { marginBottom: space.md },
  hero: { alignItems: 'center', padding: space.lg, gap: space.xs },
  note: { marginHorizontal: space.xs, marginBottom: space.sm },
  time: { ...type.readout, ...mono, letterSpacing: -1 },
  center: { textAlign: 'center', flexShrink: 1 },
});

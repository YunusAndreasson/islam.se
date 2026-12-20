import { touchTarget } from '@/theme/touch';
import { useEffect, useRef, useState } from 'react';
import { AppState, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon } from '@/components/ui/Icon';
import { ANALYTICS_EVENTS, analytics } from '@/lib/analytics';
import { markSetupHandoff, widgetOfferOccasion } from '@/lib/analytics/return-setup';
import { useLocation } from '@/lib/location/context';
import { useSettings } from '@/lib/settings/context';
import { buildPayloadAt } from '@/widget/payload';
import { observeWidgetPin, requestWidgetPin, supportsWidgetPin } from '@/widget/placement';
import { startOfZoneDay, zoneDayLength } from '@/lib/zone-time';
import { useActiveScheme, useColors } from '@/theme/useColors';
import { mono, radius, space, type } from '@/theme/tokens';
import { useReadingColumn } from '@/theme/window-layout';
import { PreviewPhoto } from './PreviewPhoto';
import { FirstRunButton } from './FirstRunButton';

const android = ['Håll ned på en tom yta på startskärmen och välj Widgetar.', 'Sök efter islam.se. Håll ned Bönetider och dra den till startskärmen.'];
const ios = ['Gå till hemskärmen. Håll ned på en tom yta.', 'Tryck på Redigera och välj Lägg till widget. På äldre iOS, tryck på +.', 'Sök efter islam.se. Välj Bönetider och tryck på Lägg till widget.'];

export function WidgetGuide({ simple, now, onClose, occasion, embedded, placed }: { simple?: boolean; embedded?: boolean; placed?: boolean; now: number; onClose: () => void; occasion?: 'first_session' | 'later' }) {
  const c = useColors();
  const column = useReadingColumn();
  const { coords, label } = useLocation();
  const { settings } = useSettings();
  const scheme = useActiveScheme();
  const [size, setSize] = useState('Mellan');
  const [moment, setMoment] = useState('Nu');
  const start = startOfZoneDay(now);
  const fraction = moment === 'Morgon' ? 0.25 : moment === 'Kväll' ? 0.75 : 0.5;
  const at = moment === 'Nu' ? now : start + zoneDayLength(start) * fraction;
  const payload = buildPayloadAt(coords, settings, at, label);
  const colors = payload.sky?.[scheme];
  const small = size === 'Liten';
  const large = size === 'Stor';
  const sunSize = small ? 17 : 24;
  const altitude = payload.solar?.altitude ?? 0;
  const google = Platform.OS === 'android';
  const [mode, setMode] = useState<'loading' | 'pin' | 'manual'>(google ? 'loading' : 'manual');
  const [busy, setBusy] = useState(false);
  const flight = useRef(false);
  const awaitingPlacement = useRef(false);
  const mounted = useRef(true);
  const openedAt = useRef(now);
  useEffect(() => {
    let current = true;
    mounted.current = true;
    void Promise.resolve(occasion ?? widgetOfferOccasion(openedAt.current)).then(visit =>
      analytics.track(ANALYTICS_EVENTS.RETURN_OFFER_VIEWED, { surface: 'widget_guide', kind: 'widget', occasion: visit }));
    void markSetupHandoff('widget', true);
    if (google) void supportsWidgetPin().then(supported => {
      if (!current) return;
      setMode(supported ? 'pin' : 'manual');
      if (!supported) void analytics.track(ANALYTICS_EVENTS.WIDGET_SETUP_REQUESTED, { route: 'android_gallery', launcher_result: 'unsupported' });
    });
    else void analytics.track(ANALYTICS_EVENTS.WIDGET_SETUP_REQUESTED, { route: 'ios_gallery', launcher_result: 'not_applicable' });
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'background') void markSetupHandoff('widget', true);
    });
    return () => { current = false; mounted.current = false; subscription.remove(); };
  }, [google, occasion]);
  useEffect(() => {
    const subscription = observeWidgetPin(() => {
      if (awaitingPlacement.current && !embedded) onClose();
    });
    return () => subscription?.remove();
  }, [onClose, embedded]);
  function close() { void markSetupHandoff('widget', false); onClose(); }
  async function pin() {
    if (flight.current) return;
    flight.current = true;
    awaitingPlacement.current = true;
    setBusy(true);
    const result = await requestWidgetPin();
    void analytics.track(ANALYTICS_EVENTS.WIDGET_SETUP_REQUESTED, { route: 'android_pin', launcher_result: result });
    if (!mounted.current) return;
    flight.current = false;
    setBusy(false);
    if (result !== 'accepted') {
      awaitingPlacement.current = false;
      setMode('manual');
    }
  }
  const ink = { color: c.ink };
  const muted = { color: c.inkMuted };
  const minutes = Math.max(0, Math.round(((payload.nextAtMs ?? at) - at) / 60000));
  const marker = payload.nextKey === 'sunrise';
  const nextLabel = payload.nextIsTomorrow ? 'Nästa bön i morgon' : marker ? 'Soluppgång' : 'Nästa bön';
  const name = marker ? 'Fajr slutar' : payload.nextArabic;
  const horizon = colors && <View style={[styles.horizon, { backgroundColor: colors[2] }, small && styles.smallHorizon]}>
    {small && altitude < -12 && [[5, 6, 1.3, .59], [13, 11, 2, .94], [20, 7, 1.1, .67], [31, 13, 1.3, .59], [37, 8, 1.7, .86]].map(
      ([left, y, d, opacity]) => <View key={left} style={{ position: 'absolute', left, bottom: y, width: d, height: d,
        borderRadius: radius.round, backgroundColor: colors[2], opacity }} />,
    )}
    <View style={[styles.sun, { backgroundColor: colors[2],
      transform: [
        { translateX: sunSize * 0.48 * Math.sin((payload.solar?.hourAngle ?? 0) * Math.PI / 180) },
        { translateY: -sunSize * 0.55 * Math.max(-0.65, Math.min(1, altitude / 48)) },
        { scale: sunSize / 24 * (altitude < -12 ? 0.2 : 0.68) },
      ] }]} />
  </View>;
  const sunrise = payload.rows.find(row => row.isMarker);
  const choice = (values: string[], selected: string, select: (value: string) => void) => (
    <View style={[styles.choices, { backgroundColor: c.paperSunken }]}>
      {values.map(value => (
        <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: selected === value }}
          style={[styles.choice, selected === value && { backgroundColor: c.surface }]} onPress={() => select(value)}>
          <Text style={[type.caption, selected === value ? ink : muted]}>{value}</Text>
        </Pressable>
      ))}
    </View>
  );
  const target = google ? 48 : 44;
  const content = (
      <View style={[column, styles.page]} onAccessibilityEscape={close}>
        {!embedded && <Pressable accessibilityRole="button" accessibilityLabel="Stäng" onPress={close}
          style={[styles.close, { width: target, height: target, backgroundColor: c.surface, borderColor: c.hairline }]}>
          <Icon name="close" size={22} color={c.ink} />
        </Pressable>}
        <ScrollView contentContainerStyle={styles.content}>
          <Text accessibilityRole="header" style={[type.title, ink, embedded && styles.title]}>Bönetider på{'\n'}{google ? 'startskärmen' : 'hemskärmen'}</Text>
          {embedded && <Text style={[type.body, muted]}>Med en widget ser du när nästa bön börjar utan att öppna appen.</Text>}
          {!simple && choice(['Liten', 'Mellan', 'Stor'], size, setSize)}
          <View accessible accessibilityLabel={`Bönetider för ${label}, ${nextLabel.toLowerCase()} ${name} ${payload.nextTime}${payload.nextIsTomorrow && !small ? '. Bönetider för i dag.' : ''}`}
            style={[styles.backdrop, { borderColor: c.hairline }, embedded && { minHeight: 244 }]}>
            <PreviewPhoto scene="widget" testID="widget-preview-photo" />
            <View style={[styles.widget, { backgroundColor: c.paper, borderColor: c.hairline },
              small && { width: 167, minHeight: 167, justifyContent: 'space-between', alignSelf: 'center' },
              colors && { backgroundImage: [{ type: 'linear-gradient', direction: 'to bottom',
                colorStops: [{ color: colors[0] }, { color: colors[1] }] }] }]}>
              {!small && <View style={styles.context}>
                <Text numberOfLines={1} style={[type.caption, ink, { flexShrink: 1 }]}>{label}</Text>
                <Text style={[type.caption, ink]}>{payload.hijri}</Text>
              </View>}
              <View style={styles.context}>
                <View style={styles.hero}>
                  {small ? <>
                    {(marker || payload.nextIsTomorrow) && <Text style={[type.caption, ink]}>{marker ? 'Soluppgång' : 'I morgon'}</Text>}
                    <View style={styles.nameRow}>
                      <Text adjustsFontSizeToFit numberOfLines={1} style={[type.headline, ink, { flex: 1 }]}>{name}</Text>
                      {horizon}
                    </View>
                    <Text adjustsFontSizeToFit numberOfLines={1} style={[type.title, mono, ink, styles.smallTime]}>{payload.nextTime}</Text>
                  </> : <>
                    <Text style={[type.caption, ink]}>{nextLabel}</Text>
                    <Text adjustsFontSizeToFit numberOfLines={1} style={[type.headline, mono, styles.time, ink]}>
                      {name + '  ' + payload.nextTime}
                    </Text>
                  </>}
                  {payload.nextAtMs != null && <Text style={[type.caption, mono, ink]}>
                    om {minutes >= 60 ? Math.floor(minutes / 60) + ' tim ' : ''}{minutes % 60} min
                  </Text>}
                </View>
                {!small && horizon}
              </View>
              {small ? <Text numberOfLines={1} style={[type.caption, ink]}>{label}</Text> : (
                <View style={[styles.table, { borderColor: c.hairline }]}>
                  {payload.nextIsTomorrow && <Text style={[type.caption, ink]}>I dag</Text>}
                  <View style={[styles.schedule, large && { flexDirection: 'column' }]}>
                    {payload.rows.filter(row => !row.isMarker).map(row => (
                      <View key={row.key} style={[styles.cell, large && styles.row, row.isCurrent && { backgroundColor: '#ffffff30' }]}>
                        <Text style={[type.caption, ink, row.isNext && { fontWeight: '700' }]}>{row.arabic}</Text>
                        <Text style={[type.caption, mono, ink]}>{row.time}</Text>
                      </View>
                    ))}
                  </View>
                  {large && <>
                    <View style={styles.context}>
                      {sunrise && !marker && <Text style={[type.caption, ink]}>Soluppgång {sunrise.time}</Text>}
                      {!(payload.nextIsTomorrow && payload.nextKey === 'fajr') &&
                        <Text style={[type.caption, ink]}>Fajr i morgon {payload.tomorrowFajr}</Text>}
                    </View>
                    <View style={styles.context}>
                      <Text style={[type.bodyStrong, ink]}>Qibla</Text>
                      <Text style={[type.bodyStrong, ink]}>Kalender</Text>
                    </View>
                  </>}
                </View>
              )}
            </View>
          </View>
          {!simple && choice(['Nu', 'Morgon', 'Mitt på dagen', 'Kväll'], moment, setMoment)}
          {!simple && <Text style={[type.caption, muted]}>
            {small ? 'Den lilla widgeten visar hur lång tid det är kvar till nästa bön.' : large ? 'Den stora widgeten har även genvägar till Qibla och kalendern.' : 'Tryck på en bönetid i widgeten för att se den på kartan.'}
          </Text>}
          {google && <Text style={[type.caption, muted]}>Håll ned widgeten på startskärmen och dra i kanterna för att ändra storlek.</Text>}
          {mode === 'manual' && (google ? android : ios).map((line, i) =>
            <View key={line} accessible accessibilityLabel={`${i + 1}. ${line}`} style={styles.step}>
              <Text style={[type.bodyStrong, { color: c.accent }]}>{i + 1}.</Text>
              <Text style={[type.body, muted, { flex: 1 }]}>{line}</Text>
            </View>)}
          {!simple && !google && <Text style={[type.body, muted]}>
            Vill du också se bönetiderna på låsskärmen? Håll fingret på låsskärmen. Välj Anpassa och sedan Låsskärm. Tryck på widgetområdet och välj islam.se.
          </Text>}
        </ScrollView>
        {placed && <Text accessibilityLiveRegion="polite" style={[type.callout, { color: c.highlightText, textAlign: 'center', marginBottom: space.md }]}>Widgeten finns på {google ? 'startskärmen' : 'hemskärmen'}.</Text>}
        {!placed && mode === 'pin' && <FirstRunButton filled label="Lägg till widget" disabled={busy} onPress={() => void pin()} />}
        {(placed || mode === 'manual' && (simple || google || embedded)) && <FirstRunButton filled label={embedded ? 'Fortsätt' : 'Klart'} onPress={close} />}
      </View>
  );
  if (embedded) return content;
  return <Modal visible onRequestClose={close}>
    <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }}>
      {content}
    </SafeAreaView>
  </Modal>;
}

const styles = StyleSheet.create({
  // The three first-run panels (this, the reminder preview, the city picker) are one flow and
  // share one gutter. They had three: 20, 22 and 23.
  title: { fontFamily: 'Literata', fontWeight: '400', lineHeight: 38 },
  page: { flex: 1, paddingHorizontal: space.xl, paddingVertical: space.sm },
  close: { alignSelf: 'flex-end', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: radius.round },
  content: { gap: space.md, paddingTop: space.lg, paddingBottom: space.xl },
  backdrop: { overflow: 'hidden', borderWidth: 1, borderRadius: radius.xl, minHeight: 192, justifyContent: 'center', marginVertical: space.sm },
  widget: { margin: space.lg, gap: space.sm, borderRadius: radius.lg, borderWidth: 1, padding: space.lg },
  context: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.xs },
  hero: { flex: 1, gap: 2 },
  choices: { flexDirection: 'row', borderRadius: radius.lg, padding: 3 },
  choice: { flex: 1, minHeight: touchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radius.lg },
  horizon: { width: 52, height: 1, alignItems: 'center', justifyContent: 'center' },
  smallHorizon: { width: 44 },
  nameRow: { flexDirection: 'row', alignItems: 'center', minHeight: 28, gap: space.xs },
  smallTime: { fontSize: 38, lineHeight: 44 },
  sun: { width: 24, height: 24, borderRadius: radius.round },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: space.xs },
  // The widget's own numeral, drawn the way the real widget draws it — a mock of another
  // surface, so it is not a tier of this app's scale.
  time: { fontSize: 22, lineHeight: 28 },
  table: { paddingTop: space.xs, borderTopWidth: StyleSheet.hairlineWidth, gap: space.xs },
  schedule: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  cell: { alignItems: 'center', flexGrow: 1, paddingHorizontal: space.xs, paddingVertical: 2, borderRadius: radius.sm },
  step: { flexDirection: 'row', gap: space.sm, alignItems: 'baseline', paddingHorizontal: space.xs },
});

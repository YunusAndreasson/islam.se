import { touchTarget } from '@/theme/touch';
import { useEffect, useRef, useState } from 'react';
import { AppState, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CloseButton } from '@/components/ui/CloseButton';
import { ANALYTICS_EVENTS, analytics } from '@/lib/analytics';
import { markSetupHandoff, widgetOfferOccasion } from '@/lib/analytics/return-setup';
import { observeWidgetPin, requestWidgetPin, supportsWidgetPin } from '@/widget/placement';
import { startOfZoneDay, zoneDayLength } from '@/lib/zone-time';
import { useColors } from '@/theme/useColors';
import { radius, space, type } from '@/theme/tokens';
import { useReadingColumn } from '@/theme/window-layout';
import { PreviewPhoto } from './PreviewPhoto';
import { FirstRunButton } from './FirstRunButton';
import { ANDROID_WIDGET_STEPS, IOS_WIDGET_STEPS } from './widget-steps';
import { WidgetSample, type WidgetSize } from './WidgetSample';

export function WidgetGuide({ simple, now, onClose, occasion, embedded, placed }: { simple?: boolean; embedded?: boolean; placed?: boolean; now: number; onClose: () => void; occasion?: 'first_session' | 'later' }) {
  const c = useColors();
  const column = useReadingColumn();
  const [size, setSize] = useState<WidgetSize>('Mellan');
  const [moment, setMoment] = useState('Nu');
  const start = startOfZoneDay(now);
  const fraction = moment === 'Morgon' ? 0.25 : moment === 'Kväll' ? 0.75 : 0.5;
  const at = moment === 'Nu' ? now : start + zoneDayLength(start) * fraction;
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
  const choice = <T extends string>(values: readonly T[], selected: T, select: (value: T) => void) => (
    <View style={[styles.choices, { backgroundColor: c.paperSunken }]}>
      {values.map(value => (
        <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: selected === value }}
          style={[styles.choice, selected === value && { backgroundColor: c.surface }]} onPress={() => select(value)}>
          <Text style={[type.caption, selected === value ? ink : muted]}>{value}</Text>
        </Pressable>
      ))}
    </View>
  );
  const content = (
      <View style={[column, styles.page]} onAccessibilityEscape={close}>
        {!embedded && <View style={styles.close}><CloseButton onPress={close} /></View>}
        <ScrollView contentContainerStyle={styles.content}>
          <Text accessibilityRole="header" style={[type.title, ink, embedded && styles.title]}>Bönetider på{'\n'}{google ? 'startskärmen' : 'hemskärmen'}</Text>
          {embedded && <Text style={[type.body, muted]}>Med en widget ser du när nästa bön börjar utan att öppna appen.</Text>}
          {!simple && choice(['Liten', 'Mellan', 'Stor'], size, setSize)}
          <View style={[styles.backdrop, { borderColor: c.hairline }, embedded && { minHeight: 244 }]}>
            <PreviewPhoto scene="widget" testID="widget-preview-photo" />
            <View style={styles.sample}><WidgetSample now={at} size={size} /></View>
          </View>
          {!simple && choice(['Nu', 'Morgon', 'Mitt på dagen', 'Kväll'], moment, setMoment)}
          {!simple && size === 'Stor' && <Text style={[type.caption, muted]}>Tryck på Qibla eller Kalender i widgeten för att öppna dem direkt.</Text>}
          {google && <Text style={[type.caption, muted]}>Håll ned widgeten på startskärmen och dra i kanterna för att ändra storlek.</Text>}
          {mode === 'manual' && (google ? ANDROID_WIDGET_STEPS : IOS_WIDGET_STEPS).map((line, i) =>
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
  close: { alignSelf: 'flex-end' },
  content: { gap: space.md, paddingTop: space.lg, paddingBottom: space.xl },
  backdrop: { overflow: 'hidden', borderWidth: 1, borderRadius: radius.xl, minHeight: 192, justifyContent: 'center', marginVertical: space.sm },
  sample: { margin: space.lg },
  choices: { flexDirection: 'row', borderRadius: radius.lg, padding: 3 },
  choice: { flex: 1, minHeight: touchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radius.lg },
  step: { flexDirection: 'row', gap: space.sm, alignItems: 'baseline', paddingHorizontal: space.xs },
});

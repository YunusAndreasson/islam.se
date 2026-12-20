// Beat four: the widget.
//
// The last thing the first run says: the time is also there without opening the app. It
// shows the widget itself, with the reader's town and next prayer in it, and then does the
// most each platform allows. Android can ask the launcher to place one; iOS has no such
// request, so the beat gives Apple's own three steps in Apple's own Swedish words and trusts
// the reader with them.
//
// Nothing here is a condition for finishing. The one filled button either places the widget
// or ends the first run.
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet, Text, View } from 'react-native';

import { ANALYTICS_EVENTS, analytics } from '@/lib/analytics';
import { markSetupHandoff } from '@/lib/analytics/return-setup';
import { space, type } from '@/theme/tokens';
import { useColors } from '@/theme/useColors';
import { requestWidgetPin, supportsWidgetPin } from '@/widget/placement';

import { BeatLead, BeatNote, BeatTitle, IntroButton } from '../parts';
import { Plate } from '../Plate';
import { WidgetSample } from '../WidgetSample';

// Apple's wording, from its Swedish support text (support.apple.com/sv-se/118610, read
// 2026-12-20): the button is »Ändra«, not »Redigera«.
export const IOS_WIDGET_STEPS = [
  'Tryck på och håll ned ett tomt område på hemskärmen.',
  'Tryck på Ändra och sedan på Lägg till widget.',
  'Sök efter islam.se och välj Bönetider.',
];
export const ANDROID_WIDGET_STEPS = [
  'Håll ned på en tom yta på startskärmen och välj Widgetar.',
  'Sök efter islam.se och dra Bönetider till startskärmen.',
];

export function WidgetBeat({ now, placed, occasion, onDone }: {
  now: number;
  /** The OS reports a prayer widget on the home screen. */
  placed: boolean;
  occasion: 'first_session' | 'later';
  onDone: () => void;
}) {
  const c = useColors();
  const google = Platform.OS === 'android';
  const screen = google ? 'startskärmen' : 'hemskärmen';
  // Android: whether the launcher takes a pin request is asked once; until it answers there
  // is no button to press wrongly.
  const [mode, setMode] = useState<'loading' | 'pin' | 'manual'>(google ? 'loading' : 'manual');
  const [busy, setBusy] = useState(false);
  const flight = useRef(false);
  const alive = useRef(true);

  useEffect(() => {
    let current = true;
    alive.current = true;
    void analytics.track(ANALYTICS_EVENTS.RETURN_OFFER_VIEWED, { surface: 'widget_guide', kind: 'widget', occasion });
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
    return () => { current = false; alive.current = false; subscription.remove(); };
  }, [google, occasion]);

  async function pin() {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    const result = await requestWidgetPin();
    void analytics.track(ANALYTICS_EVENTS.WIDGET_SETUP_REQUESTED, { route: 'android_pin', launcher_result: result });
    if (!alive.current) return;
    flight.current = false;
    setBusy(false);
    // The launcher's own sheet is up now, or it refused; either way the written steps are
    // the fallback and »Klar« the way on. A placed widget is reported through `placed`.
    setMode('manual');
  }
  function done() { void markSetupHandoff('widget', false); onDone(); }

  const steps = google ? ANDROID_WIDGET_STEPS : IOS_WIDGET_STEPS;
  return (
    <View style={styles.beat}>
      <View style={styles.message}>
        <BeatTitle compact>Bönetider på {screen}</BeatTitle>
        <BeatLead>Se nästa bön utan att öppna appen.</BeatLead>
      </View>
      <Plate scene="widget" crowded={!placed && mode === 'manual'}>
        <WidgetSample now={now} />
      </Plate>
      {placed ? (
        <BeatNote live tone="ink">Widgeten finns redan på {screen}.</BeatNote>
      ) : mode === 'manual' && (
        <View style={styles.steps}>
          {steps.map((line, i) => (
            <View key={line} accessible accessibilityLabel={`${i + 1}. ${line}`} style={styles.step}>
              <Text style={[type.bodyStrong, styles.number, { color: c.highlightText }]}>{i + 1}</Text>
              <Text style={[type.body, styles.grow, { color: c.ink }]}>{line}</Text>
            </View>
          ))}
        </View>
      )}
      {!placed && mode === 'pin'
        ? <IntroButton label="Lägg till widget" busy={busy} onPress={() => void pin()} />
        : <IntroButton label="Klar" disabled={mode === 'loading' && !placed} onPress={done} />}
    </View>
  );
}

const styles = StyleSheet.create({
  beat: { gap: space.lg },
  message: { gap: space.sm },
  steps: { gap: space.md },
  step: { flexDirection: 'row', gap: space.md, alignItems: 'baseline' },
  number: { width: 16, textAlign: 'center' },
  grow: { flex: 1 },
});

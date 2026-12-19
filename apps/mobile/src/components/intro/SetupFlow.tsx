import { useEffect, type ReactNode } from 'react';
import { Modal, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FajrAlarmScreen } from '@/components/settings/FajrAlarmScreen';
import { alarmKit } from '@/lib/fajr-alarm';
import { ANALYTICS_EVENTS, analytics } from '@/lib/analytics';
import { useIntro } from '@/lib/intro-context';
import { useColors } from '@/theme/useColors';
import { radius, space, type } from '@/theme/tokens';
import { useReadingColumn } from '@/theme/window-layout';
import { PreviewPhoto } from './PreviewPhoto';
import { FirstRunButton } from './FirstRunButton';
import { WidgetGuide } from './WidgetGuide';

export type SetupStage = 'personal' | 'widget' | 'reminders' | 'alarm' | 'summary';

export function restoredStage(step?: string): SetupStage {
  if (step === 'widget' || step === 'reminders' || step === 'summary') return step;
  if (step === 'alarm') return alarmKit ? 'alarm' : 'summary';
  return 'personal';
}

export function SetupFlow({ stage, change, exit, placed, now, occasion, children, enabled, confirmation, error }: {
  stage: 'widget' | 'reminders' | 'alarm';
  change: (stage: SetupStage) => void;
  exit: () => void;
  placed: boolean;
  now: number;
  occasion: 'first_session' | 'later';
  enabled: boolean;
  confirmation: ReactNode;
  children: ReactNode;
  error: string;
}) {
  const c = useColors();
  const column = useReadingColumn();
  const { replaying } = useIntro();
  const index = stage === 'widget' ? 0 : stage === 'reminders' ? 1 : 2;
  const total = alarmKit ? 3 : 2;
  const previous = () => change(stage === 'widget' ? 'personal' : stage === 'reminders' ? 'widget' : 'reminders');
  const next = () => change(stage === 'widget' ? 'reminders' : stage === 'reminders' && alarmKit ? 'alarm' : 'summary');
  useEffect(() => {
    void analytics.track(ANALYTICS_EVENTS.ONBOARDING_STEP_VIEWED, { step: stage, index: index + 2, replay: replaying });
  }, [stage, index, replaying]);
  return <Modal visible onRequestClose={previous}>
    <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }}>
      <View style={[column, { flex: 1 }]} onAccessibilityEscape={previous}>
        <View style={{ paddingHorizontal: space.xl }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <FirstRunButton label="Tillbaka" icon="back" onPress={previous} />
            <FirstRunButton label="Hoppa över" onPress={exit} />
          </View>
          <View accessible accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: total, now: index + 1 }}
            accessibilityLabel="Anpassa bönetiderna" style={{ flexDirection: 'row', gap: space.xs }}>
            {Array.from({ length: total }, (_, i) => <View key={i} style={{ flex: 1, height: 3, borderRadius: 2,
              backgroundColor: i <= index ? c.highlightText : c.border }} />)}
          </View>
        </View>
        {stage === 'widget' ? <WidgetGuide embedded placed={placed} now={now} occasion={occasion} onClose={next} />
          : stage === 'alarm' ? <FajrAlarmScreen onContinue={next} />
          : !enabled ? children : <View style={{ flex: 1, paddingHorizontal: space.xl }}>
            <ScrollView contentContainerStyle={{ paddingTop: space.xl, gap: space.md }}>
              <Text accessibilityRole="header" style={[type.title, { color: c.ink, fontFamily: 'Literata', fontWeight: '400', lineHeight: 38 }]}>Påminnelser</Text>
              <View style={{ overflow: 'hidden', borderRadius: radius.lg, aspectRatio: 1.65 }}>
                <PreviewPhoto scene="reminders" testID="reminders-confirmation-photo" />
              </View>
              {confirmation}
            </ScrollView>
            <FirstRunButton filled label="Fortsätt" onPress={next} />
          </View>}
        {!!error && <Text accessibilityRole="alert" style={[type.callout, { color: c.ink, paddingHorizontal: space.xl }]}>{error}</Text>}
        {!(stage === 'reminders' && enabled || stage === 'widget' && placed) &&
          <FirstRunButton label="Inte nu" onPress={next} />}
      </View>
    </SafeAreaView>
  </Modal>;
}

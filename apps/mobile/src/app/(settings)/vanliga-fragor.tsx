// Vanliga frågor (FAQ) — split out from Om so it gets a peer link in Inställningar
// and the user can jump straight here without scrolling past the masthead.
// The FAQ copy lives in `lib/about` so the Om page can (later) cross-reference it
// without duplication.
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMemo } from 'react';

import { FaqItem } from '@/components/about/FaqItem';
import { PrayerLegend } from '@/components/map/PrayerLegend';
import { SettingSection } from '@/components/settings/SettingSection';
import { ModalBar } from '@/components/ui/ModalBar';
import { FAQ } from '@/lib/about';
import { space, type } from '@/theme/tokens';
import { type Palette } from '@/theme/tokens';
import { useColors } from '@/theme/useColors';

export default function VanligaFragor() {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);
  return (
    <View style={styles.screen}>
      <ModalBar variant="back" fallback="/installningar" />
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={styles.header}>Vanliga frågor</Text>
        <SettingSection title="Frågor och svar">
          {FAQ.map((item, i) => (
            <FaqItem
              key={item.question}
              question={item.question}
              answer={item.answer}
              extra={item.legend ? <PrayerLegend /> : undefined}
              divider={i > 0}
            />
          ))}
        </SettingSection>
      </ScrollView>
    </View>
  );
}

function makeStyles(c: Palette) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.paper },
    // No top padding — see the note on `content` in installningar.tsx: one title line for every sheet.
    content: { paddingHorizontal: space.lg, paddingBottom: space.xxxl + space.lg },
    header: { ...type.title, color: c.ink, marginBottom: space.xl, marginTop: space.xs },
  });
}

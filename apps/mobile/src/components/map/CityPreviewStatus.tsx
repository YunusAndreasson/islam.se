import { useEffect, useEffectEvent, useRef } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, useWindowDimensions, View, type ViewInstance } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { GlassSurface } from '@/components/ui/GlassSurface';
import { Icon } from '@/components/ui/Icon';
import { motion, radius, space, type } from '@/theme/tokens';
import { useSkyGlass } from '@/theme/skyChrome';
import { useColors } from '@/theme/useColors';
import { useCardInsets } from '@/theme/window-layout';

export function CityPreviewStatus({ name, arriving, fajr, comparison, top, reduceMotion, onClose }: {
  name: string;
  arriving: boolean;
  fajr: string;
  comparison?: string;
  top: number;
  reduceMotion: boolean;
  onClose: () => void;
}) {
  const c = useColors();
  const sky = useSkyGlass();
  const insets = useCardInsets(space.md);
  const { width, fontScale } = useWindowDimensions();
  const available = width - insets.left - insets.right - space.md - 17 - space.sm * 2 - 48;
  const detail = !arriving && comparison && available / fontScale >= Math.max(240, comparison.length * 6.8)
    ? comparison : undefined;
  const status = useRef<ViewInstance>(null);
  const focus = useEffectEvent(() => {
    if (status.current) AccessibilityInfo.sendAccessibilityEvent(status.current, 'focus');
  });
  useEffect(() => {
    if (arriving) return;
    const frame = requestAnimationFrame(() => focus());
    return () => cancelAnimationFrame(frame);
  }, [arriving, name]);

  const label = arriving ? `Flyttar till ${name}` : `Visar ${name}`;
  return (
    <Animated.View
      style={[styles.wrap, insets, { top }]}
      pointerEvents="box-none"
      entering={reduceMotion ? undefined : FadeIn.duration(motion.fast)}
      exiting={reduceMotion ? undefined : FadeOut.duration(motion.fast)}
    >
      <GlassSurface style={styles.card} tint={sky.cardGlass} borderRadius={radius.lg}>
        <View style={styles.row}>
          <Icon name="place" size={17} color={c.accent} accessibilityElementsHidden importantForAccessibility="no" />
          <View ref={status} accessible accessibilityRole="text" testID="city-preview-status"
            accessibilityLabel={arriving ? label : [label, 'Fajr ' + fajr, detail].filter(Boolean).join(', ')}
            onAccessibilityEscape={onClose} style={styles.label}>
            <Text style={[type.callout, { color: c.ink }]}>{label}</Text>
            {detail && <Text style={[type.caption, { color: c.inkMuted }]}>{detail}</Text>}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tillbaka till kartan"
            testID="city-preview-close"
            onPress={onClose}
            onAccessibilityEscape={onClose}
            style={({ pressed }) => [styles.close, pressed && { opacity: 0.6 }]}
          >
            <Icon name="close" size={20} color={c.ink} />
          </Pressable>
        </View>
      </GlassSurface>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', alignItems: 'center' },
  card: { flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', columnGap: space.sm, paddingStart: space.md },
  label: { flexShrink: 1, paddingVertical: space.sm },
  close: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
});

import { useEffect } from 'react';
import { Canvas, Fill, Image, LinearGradient, useImage, vec } from 'react-native-skia';
import { useSharedValue, withTiming } from 'react-native-reanimated';
import { Image as NativeImage, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { fajrExample } from '@/lib/solar/demo-year';
import { mono, radius, space, type } from '@/theme/tokens';
import { useColors } from '@/theme/useColors';
import { FirstRunButton } from './FirstRunButton';

export type Story = {
  examples: ReturnType<typeof fajrExample>[];
  month: 5 | 11;
  select: (month: 5 | 11) => void;
  line: boolean;
  place?: string;
};

const junePhoto = require('../../../assets/first-run/june.webp');
const decemberPhoto = require('../../../assets/first-run/december.webp');

export function Dawn({ winter, reduced, top, onBottom }: {
  winter: boolean; reduced: boolean; top: number; onBottom: (y: number) => void;
}) {
  const summer = useImage(junePhoto);
  const snow = useImage(decemberPhoto);
  const opacity = useSharedValue(winter ? 1 : 0);
  const { width, height, fontScale } = useWindowDimensions();
  const h = Math.max(top + 128, height * 0.32);
  useEffect(() => {
    opacity.set(withTiming(winter ? 1 : 0, { duration: reduced ? 0 : 550 }));
  }, [opacity, reduced, winter]);
  return <View pointerEvents="none" style={[styles.dawn, { height: h }]}
    onLayout={e => onBottom(e.nativeEvent.layout.height)}>
    {(!summer || !snow) && <NativeImage accessible={false} source={winter ? decemberPhoto : junePhoto}
      style={{ width: '100%', height: '100%', backgroundColor: '#142139' }} />}
    <Canvas style={StyleSheet.absoluteFill}>
      {summer && snow && <>
      <Image image={summer} x={0} y={0} width={width} height={h} fit="cover" />
      <Image image={snow} opacity={opacity} x={0} y={0} width={width} height={h} fit="cover" />
      </>}
      <Fill>
        <LinearGradient start={vec(0, 0)} end={vec(width, h * 0.6)}
          colors={['#061128ed', '#06112880', '#06112800']} />
      </Fill>
      <Fill blendMode="dstIn">
        <LinearGradient start={vec(0, h * 0.65)} end={vec(0, h)} colors={['#000000', '#00000000']} />
      </Fill>
    </Canvas>
    <View style={[StyleSheet.absoluteFill, { paddingTop: top + 8, paddingHorizontal: space.xl }]}>
      <Text style={[type.label, styles.white]} maxFontSizeMultiplier={1.3}>islam.se</Text>
      <Text accessibilityRole="header" maxFontSizeMultiplier={1.15} style={[styles.title, styles.white,
        (height < 720 || fontScale > 1.15) && type.introCompact]}>{'Följ Fajr\növer Sverige'}</Text>
    </View>
  </View>;
}

export function SeasonStory({ story, choose, skip }: { story: Story; choose: () => void; skip: () => void }) {
  const c = useColors();
  const current = story.examples.find(item => item.month === story.month);
  return <View style={{ paddingTop: space.lg, gap: space.sm }}>
    <Text accessibilityRole="header" style={[type.headline, { color: c.ink }]}>Fajr i Stockholm</Text>
    <View style={{ flexDirection: 'row', gap: space.sm }}>
      {story.examples.map(item => {
        const selected = item.month === story.month;
        const color = selected ? c.highlightText : c.inkMuted;
        return <Pressable key={item.month} accessibilityRole="button" accessibilityState={{ selected }}
          accessibilityLabel={item.date + ', Fajr ' + (item.instant ? item.time : 'kan inte beräknas')}
          onPress={() => story.select(item.month)}
          style={[styles.option, { backgroundColor: c.paperSunken, borderColor: selected ? color : 'transparent' }]}>
          <Text style={[type.caption, { color }]}>{item.date}</Text>
          <Text style={[type.title, mono, { color: selected ? c.ink : color }]}>{item.time}</Text>
        </Pressable>;
      })}
    </View>
    <Text accessibilityLiveRegion="polite" style={[type.callout, { color: c.inkMuted }]}>
      {!current?.instant ? 'Fajr kan inte beräknas med vald metod.' : story.line
        ? 'På alla platser längs linjen börjar Fajr samtidigt. Växla mellan juni och december.'
        : 'På kartan kan du följa varje bön som en linje genom Sverige.'}
    </Text>
    <FirstRunButton filled label={story.place ? 'Visa tider för ' + story.place : 'Välj min stad'} onPress={choose} />
    <FirstRunButton label={story.place ? 'Hoppa över' : 'Visa dagens bönetider'} onPress={skip} />
  </View>;
}

const styles = StyleSheet.create({
  dawn: { position: 'absolute', top: 0, left: 0, right: 0, overflow: 'hidden' },
  title: { ...type.introTitle, marginTop: space.sm },
  white: { color: '#fff', textShadowColor: '#08183688', textShadowRadius: 8, textShadowOffset: { width: 0, height: 1 } },
  option: { flex: 1, alignItems: 'center', borderRadius: radius.md, paddingVertical: space.sm, borderWidth: 1.5 },
});

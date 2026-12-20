import { useEffect, useState } from 'react';
import { Image, Text, View, useWindowDimensions } from 'react-native';
import { mono, space, type } from '@/theme/tokens';
import { useColors } from '@/theme/useColors';
import { FirstRunButton } from './FirstRunButton';

export type Story = {
  date: string;
  time: string;
  arrival: string;
  ready: boolean;
  place?: string;
  reduced: boolean;
  progress: number;
  playing: boolean;
  toggle: () => void;
};

// Advance only while the map is visible. Preserve the last frame across a pause
// and discard time spent in the background or waiting for the renderer.
export function useDawnPlayback(active: boolean, ready: boolean, reduced: boolean) {
  const [progress, setProgress] = useState(0);
  const [playing, setPlaying] = useState(false);
  if (!active && progress !== 0) setProgress(0);
  if (playing && (!active || !ready || reduced || progress === 1)) setPlaying(false);
  useEffect(() => {
    if (!playing || !ready || reduced) return;
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const elapsed = Math.min(160, now - last);
      last = now;
      setProgress(value => Math.min(1, value + elapsed / 12000));
    }, 80);
    return () => clearInterval(timer);
  }, [playing, ready, reduced]);
  function toggle() {
    if (!ready) return;
    if (reduced) {
      setProgress(progress === 1 ? 0 : 1);
      return;
    }
    if (progress === 1) setProgress(0);
    setPlaying(!playing);
  }
  return { progress, playing, toggle };
}

export function Dawn({ top, onBottom }: { top: number; onBottom: (y: number) => void }) {
  const { height } = useWindowDimensions();
  return <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, minHeight: top || 1 }}
    onLayout={e => onBottom(e.nativeEvent.layout.height)}>
    {height >= 720 && <Image accessible={false} source={require('../../../assets/first-run/stockholm-dawn.webp')}
      style={{ width: '100%', height: top + height * 0.1 }} />}
  </View>;
}

export function SeasonStory({ story, choose, skip }: { story: Story; choose: () => void; skip: () => void }) {
  const c = useColors();
  const end = story.progress === 1;
  const control = story.reduced ? end ? 'Visa 20 minuter tidigare' : 'Visa vid fajr'
    : story.playing ? 'Pausa' : end ? 'Spela igen' : story.progress ? 'Fortsätt' : 'Visa rörelsen';
  return <View style={{ paddingTop: space.lg, gap: space.sm }}>
    <Text accessibilityRole="header" style={[type.headline, { color: c.ink }]}>Fajr i Stockholm</Text>
    <Text style={[type.callout, { color: c.ink }]}>
      {story.arrival === '—' ? 'Fajr kan inte beräknas med vald metod.' :
        'Det ljusnar först i öster. Linjen visar var fajr börjar och når Stockholm kl. ' + story.arrival + '.'}
    </Text>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center' }}>
      <Text style={[type.label, mono, { color: c.inkMuted }]}>{story.date} · {story.time}</Text>
      {story.ready && <FirstRunButton icon={end ? 'replay' : !story.playing && !story.reduced ? 'play' : undefined} label={control} onPress={story.toggle} />}
    </View>
    <FirstRunButton filled label={story.place ? 'Visa tider för ' + story.place : 'Välj min stad'} onPress={choose} />
    {!story.place && <FirstRunButton label="Visa tider för Stockholm" onPress={skip} />}
  </View>;
}

import { useMapNavigate } from './useMapNavigate';
import { useMemo } from 'react';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { useLocation } from '@/lib/location/context';
import { qiblaBearing } from '@/lib/qibla';
import { useAim } from '@/lib/useAim';
import { useColors } from '@/theme/useColors';
import { Icon } from '@/components/ui/Icon';
import { GlassRoundButton } from './GlassRoundButton';
import { useAimButton } from './useAimButton';
import { useNavMetrics } from './metrics';

export function CompassButton({ active }: { active: boolean }) {
  const navigate = useMapNavigate();
  const c = useColors();
  const metrics = useNavMetrics();
  const { coords } = useLocation();
  const bearing = useMemo(() => qiblaBearing(coords), [coords]);
  // The map never prompts. Only a calibrated reading can light the disc.
  const { status, rotation, hasReading } = useAim({
    active,
    request: false,
    bearing,
    output: 'arrow',
  });
  const aligned = status.aligned;
  const { lockScale, glass } = useAimButton(aligned, c);

  // Point the arrow at the qibla — the bearing minus the live heading, clockwise — on the
  // UI thread, so it tracks the phone smoothly without a React render per frame. The lock
  // scale rides along in the same transform. `rotation` is the UNWRAPPED heading (see
  // lib/useAim), so crossing north eases the short way instead of spinning 359°.
  const needleStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${bearing - rotation.get()}deg` }, { scale: lockScale.get() }],
  }));

  const arrowHue = aligned ? c.highlightText : c.ink;

  return (
    <GlassRoundButton
      metrics={metrics}
      target="navStart"
      {...glass}
      largeContentTitle="Qibla"
      accessibilityLabel={
        aligned
          ? 'Qibla – du är vänd mot Mecka'
          : !hasReading
            ? 'Qibla – kompassen är inte tillgänglig'
            : 'Qibla'
      }
      onPress={() => navigate('/qibla')}
    >
      {!hasReading ? (
        // No sensor (emulator), or no heading yet. A compass ROSE, not the arrow: an
        // arrow always claims a direction, and an upright one here would claim "Mecca is
        // straight ahead" to anyone who happened to be facing north-ish. The rose says
        // "compass" while pointing nowhere, which is the honest state.
        <Icon name="compassRose" size={metrics.glyph} color={c.inkMuted} />
      ) : (
        <Animated.View style={needleStyle}>
          <Icon name="navigationArrow" size={metrics.glyph} color={arrowHue} />
        </Animated.View>
      )}
    </GlassRoundButton>
  );
}

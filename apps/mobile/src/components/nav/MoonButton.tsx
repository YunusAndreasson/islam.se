// White days affect the Moon itself. The disc lights only when aiming at a
// Moon above the horizon, so both signals remain visible on the same night.
import { useMapNavigate } from './useMapNavigate';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { MoonDisc } from '@/components/moon/MoonDisc';
import { useMoonInk } from '@/components/moon/moonInk';
import { formatHijri, toHijri } from '@/lib/hijri';
import { useLocation } from '@/lib/location/context';
import { dayMark } from '@/lib/moon/month';
import { PHASE_NAMES, phaseKey } from '@/lib/moon/phase';
import { useCoarseNow, useMoonAppearance } from '@/lib/moon/useMoon';
import { useSettings } from '@/lib/settings/context';
import { useAim } from '@/lib/useAim';
import { zonePrayerDate } from '@/lib/zone-time';
import { useColors } from '@/theme/useColors';
import { useAimButton } from './useAimButton';
import { useNavMetrics } from './metrics';
import { GlassRoundButton } from './GlassRoundButton';

/** How often this disc re-reads where the Moon is. See the note at the call site: it is an
 *  aiming instrument now, so it cannot run on the drawing clock's ten-minute bucket. */
const AIM_TICK_MS = 60_000;

/**
 * `gpuReady` — whether the map screen lets Skia start yet (see `gpuReady` in app/bonetider).
 * Until it does, the disc draws the same phase and tilt with native views (MoonDisc's
 * `staticIcon`): this canvas is on the home screen, so mounting it at launch would start
 * Skia's GPU device and its pipeline warmup while MapLibre is still compiling its shaders.
 */
export function MoonButton({ active, gpuReady }: { active: boolean; gpuReady: boolean }) {
  const navigate = useMapNavigate();
  const c = useColors();
  const metrics = useNavMetrics();
  const { coords } = useLocation();
  const { settings } = useSettings();
  // The ten-minute drawing clock is too coarse for the 4° aim tolerance.
  // Refresh azimuth, altitude and the displayed date together.
  const at = useCoarseNow(AIM_TICK_MS, active);
  // The drawing-only half: this disc shows a phase and a tilt and never the Moon's age, and
  // the age is the expensive part (a walk over conjunctions, more than half the work). It is
  // on the map, which is the app's home screen, so that cost would land on first paint.
  const sky = useMoonAppearance(coords, at);

  // Read through the display zone exactly as the dock's date crown does.
  const today = zonePrayerDate(at);
  const hijri = toHijri(today, settings.hijriOffset);
  const white = dayMark(hijri.month, hijri.day)?.kind === 'white';
  const ink = useMoonInk(white);

  // The same hook the compass runs on, aimed at the Moon's own azimuth. `request: false` —
  // passive chrome on the home screen never raises a permission dialog; the Månen screen is
  // where that question is asked. The lock carries the calibration gate with it, so a
  // warming-up magnetometer cannot light this disc at the wrong orientation.
  const { status } = useAim({ active, request: false, bearing: sky.azimuth, output: 'status' });
  const aimed = status.aligned && sky.altitude > 0;

  const { lockScale, glass } = useAimButton(aimed, c);
  const lockStyle = useAnimatedStyle(() => ({ transform: [{ scale: lockScale.get() }] }));

  const phase = PHASE_NAMES[phaseKey(sky.phaseAngle)].toLowerCase();
  return (
    <GlassRoundButton
      metrics={metrics}
      target="nav"
      {...glass}
      largeContentTitle="Månen"
      accessibilityLabel={`Månen – ${aimed ? 'du ser mot månen, ' : ''}${phase}, ${formatHijri(today, settings.hijriOffset)}`}
      onPress={() => navigate('/manen')}
    >
      <Animated.View style={lockStyle}>
        <MoonDisc
          size={metrics.glyph}
          illumination={sky.illumination}
          tilt={sky.limbAngle}
          staticIcon={!gpuReady}
          {...ink}
        />
      </Animated.View>
    </GlassRoundButton>
  );
}

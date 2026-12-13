import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Canvas, Circle, Fill, Group, LinearGradient, Path, vec } from 'react-native-skia';
import { cancelAnimation, Easing, useDerivedValue, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import type { LatLng } from '@/lib/prayer-times';
import { sunPositionDeg } from '@/lib/solar/sun';
import type { Weather } from '@/lib/weather/forecast';
import { sky } from '@/theme/weather';

// Illustration coordinates are in a 360 × 220 frame. Scale the hills to fit,
// but keep the sun and clouds circular on wide sheets.
const cloud = 'M0 49 Q-2 34 19 32 C23 15 38 11 51 18 C63 -9 107 -3 110 26 Q138 18 143 37 Q161 36 162 49 Q156 55 130 55 L28 55 Q3 55 0 49Z';
const trees = [0, 12, 24, 34, 41, 316, 323, 335, 342, 355].map((x, i) => {
  const h = [42, 34, 28, 33, 22, 27, 38, 46, 39, 62][i]!;
  return [0, 1, 2].map(j => {
    const y = 221 - h + j*h/4;
    const r = (0.12 + j*0.04)*h;
    return 'M' + x + ' ' + y + 'l' + r + ' ' + h/2 + 'h-' + 2*r + 'Z';
  }).join('');
}).join('');

// Repeat the same tile vertically so the last and first animation frames match.
function particles(snow: boolean) {
  return Array.from({ length: 44 }, (_, i) => {
    const x = 178 + i*67 % 188;
    const y = i*47 % 80;
    return [-80, 0, 80, 160].map(d =>
      'M' + x + ' ' + (y+d) + (snow ? 'v0.2' : 'l-3 9')).join('');
  }).join('');
}
const rain = particles(false);
const flakes = particles(true);

export function WeatherSky({ point, now, icon }: { point: LatLng; now: number; icon: Weather['icon'] }) {
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const { altDeg, haDeg } = sunPositionDeg(point.latitude, point.longitude, new Date(now));
  const night = altDeg < -0.833;
  const clear = icon === 'sunny' || icon === 'clearNight';
  const open = clear || icon === 'cloudDay' || icon === 'cloudNight';
  const wet = icon === 'rain' || icon === 'sleet' || icon === 'storm';
  const snow = icon === 'snow' || icon === 'sleet';
  const colors = icon === 'storm' || (!open && night) ? sky.storm : !open ? sky.grey
    : altDeg < -7 ? sky.night : altDeg < 7 ? haDeg < 0 ? sky.dawn : sky.dusk : sky.day;
  const reduced = useReducedMotion();
  const drift = useSharedValue(0);
  const fall = useSharedValue(0);
  useEffect(() => {
    if (reduced || clear) return;
    drift.set(withRepeat(withTiming(12, { duration: 12000, easing: Easing.inOut(Easing.sin) }), -1, true));
    if (wet || snow) {
      fall.set(withRepeat(withTiming(80, { duration: wet ? 950 : 4600, easing: Easing.linear }), -1));
    }
    return () => { cancelAnimation(drift); cancelAnimation(fall); };
  }, [clear, wet, snow, reduced, drift, fall]);
  const clouds = useDerivedValue(() => [{ translateX: drift.get() }]);
  const drops = useDerivedValue(() => [{ translateY: fall.get() }]);
  const scale = Math.min(width / 360, height / 220);
  const cy = night ? 65 : 106 - Math.min(50, Math.max(0, altDeg))*1.12;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={({ nativeEvent }) => setSize(nativeEvent.layout)}>
      {width > 0 && height > 0 && (
        <Canvas style={StyleSheet.absoluteFill}>
          <Fill><LinearGradient start={vec(0, 0)} end={vec(0, height*0.8)} colors={colors} /></Fill>
          <Group transform={[{ scaleX: width/360 }, { scaleY: height/220 }]}>
            {night && open && Array.from({ length: 28 }, (_, i) =>
              <Circle key={i} cx={110+i*79%247} cy={8+i*31%126} r={i%3 ? 0.7 : 1.3} color={sky.light} opacity={0.75} />)}
            <Path path="M0 175L0 122 Q90 104 161 147 T284 135 Q330 104 360 112 V180H0Z" color={sky.ridge} opacity={0.5} />
            <Path path="M0 178V144 Q95 120 189 158 T304 150 Q339 136 360 139V180Z" color={sky.shore} opacity={0.73} />
            <Path path="M0 175H360V220H0Z">
              <LinearGradient start={vec(0,175)} end={vec(0,220)} colors={[colors[1]!, sky.ridge]} />
            </Path>
            {open && <Path path="M257 178h31m-24 4h15m-33 4h33m-16 5h37m-43 5h28m-14 6h36" style="stroke" strokeWidth={2} color={sky.light} opacity={0.54} />}
            <Path path="M0 161Q67 168 102 193L183 202L221 220H0ZM360 171L309 191L281 196L243 220H360Z" color={sky.shore} />
            <Path path={trees} color={sky.spruce} />
            {icon === 'fog' && <Path path="M100 78H331M189 102H362M138 130H320M240 160H360" strokeCap="round" style="stroke" strokeWidth={11} color={sky.cloud} opacity={0.65} />}
            {(wet || snow) && <Group transform={drops}>
              {wet && <Path path={rain} style="stroke" strokeWidth={1.4} color={sky.cloud} opacity={0.65} />}
              {snow && <Path path={flakes} style="stroke" strokeWidth={3} strokeCap="round" color={sky.light} />}
            </Group>}
          </Group>
          <Group transform={[{ translateX: width*0.76 }, { translateY: height*0.38 }, { scale }, { translateX: -274 }, { translateY: -84 }]}>
            {open && <Group transform={[{ translateY: cy }]}>
              {[73, 55, 42].map(r => <Circle key={r} cx={274} cy={0} r={r} color={sky.light} opacity={0.12} />)}
              {night ? <Path path="M284 -31 A32 32 0 1 0 306 13 A29 29 0 0 1 284 -31Z" color={sky.light} />
                : <Circle cx={274} cy={0} r={31}><LinearGradient start={vec(0,-31)} end={vec(0,31)} colors={[sky.light, sky.sun]} /></Circle>}
            </Group>}
            {!clear && <Group transform={clouds}>
              {!open && <Path path={cloud} transform={[{ translateX: 236 }, { translateY: 12 }]} color={sky.shadow} opacity={0.65} />}
              <Path path={cloud} transform={[{ translateX: 173 }, { translateY: open ? cy+1 : 35 }, { scale: open ? 0.82 : 1 }]}>
                <LinearGradient start={vec(0,0)} end={vec(0,55)} colors={open || snow ? [sky.light, sky.cloud] : [sky.cloud, sky.shadow]} />
              </Path>
              {icon === 'storm' && <Path path="M262 75L235 117H253L242 148L282 100H262L277 75Z" color={sky.sun} />}
            </Group>}
          </Group>
          <Fill><LinearGradient start={vec(0,0)} end={vec(width*0.83,0)} colors={sky.shade} /></Fill>
        </Canvas>
      )}
    </View>
  );
}

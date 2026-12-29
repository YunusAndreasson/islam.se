// The picture at the top of the weather screen: a Swedish lake at the instant the screen
// is describing, under the sky that instant has.
//
// It is a drawing, but nothing in it is decoration. The Sun and the Moon stand where they
// really are (lib/weather/sky-model, lib/moon/ephemeris), the Moon shows tonight's phase at
// tonight's tilt, the sky's colour is a function of how far the Sun is under the horizon,
// the cloud is as much as the forecast says, and what falls, falls as hard as the forecast
// says and leans with the wind. So when the reader moves the day strip's cursor to Maghrib,
// the Sun goes down behind the ridge — because that is what Maghrib is.
//
// The scene looks SOUTH: east on the left, west on the right. That is the direction a
// Swedish Sun is in for the whole of a winter day, and it makes left-to-right read as
// morning-to-evening.
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { BlurMask, Canvas, Circle, Fill, Group, LinearGradient, Path, RadialGradient, Skia, vec } from 'react-native-skia';
import {
  cancelAnimation, Easing, type SharedValue, useDerivedValue, useReducedMotion, useSharedValue,
  withDelay, withRepeat, withSequence, withTiming,
} from 'react-native-reanimated';

import { moonAppearance } from '@/lib/moon/ephemeris';
import { crescentGeometry } from '@/lib/moon/shape';
import type { LatLng } from '@/lib/prayer-times';
import { type Forecast, phenomena, type Weather } from '@/lib/weather/forecast';
import { across, skyAt, sunAt } from '@/lib/weather/sky-model';
import { hexToLab, labToHex, mixLab } from '@/theme/oklab';
import { hexToRgba } from '@/theme/rgba';
import { sky as skyColours } from '@/theme/weather';
import { canvasColor, canvasPalette } from '@/theme/wide-color';

// Skia reads a hex as sRGB, where iOS draws the rest of the app in Display P3.
const { ridge, shore, spruce, sun: sunlight, ember, night, light, cloud, shadow } = skyColours;
const sky = canvasPalette({ ridge, shore, spruce, sun: sunlight, ember, night, light, cloud, shadow });
const SHADE = skyColours.shade.map(canvasColor);

// The landscape is drawn in a 360 × 220 frame and stretched to the card. The Sun, the Moon
// and the clouds are placed in real pixels so they stay round on a wide sheet.
const FRAME_W = 360;
const FRAME_H = 220;
// Where a body on the horizon sits, and how far up one at the top of a Swedish sky goes.
const HORIZON_Y = 150 / FRAME_H;
const TOP_Y = 26 / FRAME_H;
const TOP_ALTITUDE = 55;
// The words sit on the left. The sky's bodies cross the rest of the frame.
const BODY_LEFT = 0.4;
const BODY_RIGHT = 0.93;

const FAR_RIDGE = 'M0 175L0 122 Q90 104 161 147 T284 135 Q330 104 360 112 V180H0Z';
const NEAR_RIDGE = 'M0 178V144 Q95 120 189 158 T304 150 Q339 136 360 139V180Z';
const LAKE = 'M0 175H360V220H0Z';
const SHORE = 'M0 161Q67 168 102 193L183 202L221 220H0ZM360 171L309 191L281 196L243 220H360Z';
const BOLT = 'M262 62L235 104H253L242 135L282 87H262L277 62Z';
const SPRUCES = [0, 12, 24, 34, 41, 316, 323, 335, 342, 355].map((x, i) => {
  const h = [42, 34, 28, 33, 22, 27, 38, 46, 39, 62][i]!;
  return [0, 1, 2].map(j => {
    const y = 221 - h + j*h/4;
    const r = (0.12 + j*0.04)*h;
    return 'M' + x + ' ' + y + 'l' + r + ' ' + h/2 + 'h-' + 2*r + 'Z';
  }).join('');
}).join('');
// Two outlines, so a sky of six clouds is not one stamp six times.
const CLOUDS = [
  'M0 49 Q-2 34 19 32 C23 15 38 11 51 18 C63 -9 107 -3 110 26 Q138 18 143 37 Q161 36 162 49 Q156 55 130 55 L28 55 Q3 55 0 49Z',
  'M4 50 Q0 38 16 35 C18 22 34 16 46 23 C52 6 78 2 90 16 C104 4 128 12 128 30 Q150 28 152 44 Q154 54 138 55 L22 55 Q8 56 4 50Z',
];
const CLOUD_W = 162;
// Where each cloud starts (fractions of the frame), how big it is and which layer it is in.
// The first ones are placed off the words; a fuller sky fills in around them.
const CLOUD_SLOTS = [
  { x: 0.62, y: 0.2, scale: 0.86, far: false },
  { x: 0.2, y: 0.1, scale: 0.6, far: true },
  { x: 0.84, y: 0.36, scale: 0.7, far: true },
  { x: 0.4, y: 0.3, scale: 1.0, far: false },
  { x: 0.02, y: 0.34, scale: 0.72, far: true },
  { x: 0.74, y: 0.06, scale: 1.1, far: false },
] as const;

// A tile of streaks or flakes, repeated vertically so the last frame of the fall is the
// first. Positions come from a fixed sequence: the same sky every time it is opened.
const TILE = 120;
function fall(count: number, mark: string, width: number) {
  let path = '';
  for (let i = 0; i < count; i++) {
    const x = (i * 97.3 + (i % 7) * 31) % width - width * 0.15;
    const y = (i * 53.7 + (i % 5) * 17) % TILE;
    for (const row of [-1, 0, 1, 2, 3]) path += 'M' + x.toFixed(1) + ' ' + (y + row * TILE).toFixed(1) + mark;
  }
  return path;
}

const STARS = Array.from({ length: 34 }, (_, i) => ({
  x: (i * 79 % 251) / 251, y: (i * 31 % 127) / 127 * 0.56, r: i % 4 ? 0.8 : 1.4, a: 0.5 + (i % 3) * 0.2,
}));

const mix = (from: string, to: string, t: number) => labToHex(mixLab(hexToLab(from), hexToLab(to), t));
const clamp = (n: number, low = 0, high = 1) => Math.min(high, Math.max(low, n));

type Props = {
  point: LatLng;
  /** The instant the screen is describing, epoch ms. */
  at: number;
  forecast: NonNullable<Forecast>;
  fajrAngle?: number;
  ishaAngle?: number;
  /** Off while the screen is behind another or the app is in the background. */
  animate: boolean;
};

/** How long the scene takes to travel to a newly chosen instant. */
const GLIDE_MS = 380;

/**
 * The scene, travelling to the chosen instant instead of jumping to it: the Sun slides
 * down to Maghrib, the sky follows it.
 *
 * ⚠️ THE TRAVEL IS THIS COMPONENT'S OWN STATE. It is a state change on every frame, and
 * held by the screen it re-rendered every card on the page sixty times a second.
 */
export function WeatherScene({ at, forecast, animate, ...rest }: Props) {
  const reduced = useReducedMotion();
  const still = reduced || !animate;
  const [shown, setShown] = useState(at);
  const from = useRef(at);
  useEffect(() => {
    const start = from.current;
    // The clock's own minute is not a journey, and a still screen takes no journeys.
    if (still || Math.abs(at - start) < 5 * 60_000) {
      from.current = at;
      setShown(at);
      return;
    }
    // Timed by the frames themselves. The wall clock can be set, and stands still in a test.
    const run = { began: -1, frame: 0 };
    const step = (time: number) => {
      if (run.began < 0) run.began = time;
      const t = Math.min(1, (time - run.began) / GLIDE_MS);
      from.current = start + (at - start) * (1 - (1 - t) ** 3);
      setShown(from.current);
      if (t < 1) run.frame = requestAnimationFrame(step);
    };
    run.frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(run.frame);
  }, [at, still]);
  const weather = forecast.at(shown) ?? forecast.at(at);
  return weather ? <Scene at={shown} weather={weather} animate={animate} {...rest} /> : null;
}

type SceneProps = Omit<Props, 'forecast'> & { weather: Weather };

function Scene({ point, at, weather, fajrAngle, ishaAngle, animate }: SceneProps) {
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const reduced = useReducedMotion();
  const moving = animate && !reduced;

  const { latitude, longitude } = point;
  const sun = sunAt(latitude, longitude, at);
  // The ephemeris is four library calls. A Moon five minutes on has not visibly moved.
  const moonAt = Math.round(at / 300_000) * 300_000;
  const moon = useMemo(() => moonAppearance({ latitude, longitude }, new Date(moonAt)), [latitude, longitude, moonAt]);
  const air = phenomena(weather.code);
  const heaven = skyAt({ altitude: sun.altitude, hourAngle: sun.hourAngle, cloud: weather.cloud, code: weather.code, fajrAngle, ishaAngle });
  const tone = { ...heaven, zenith: canvasColor(heaven.zenith), horizon: canvasColor(heaven.horizon) };
  // 0 in daylight, 1 once the Sun is well down: how much the land has lost its colour.
  const dusk = clamp(-sun.altitude / 12 + 0.25);
  const wind = weather.wind ?? 0;
  // Looking south, a west wind crosses the frame from right to left.
  const push = weather.direction === undefined ? -0.4 : Math.sin(weather.direction * Math.PI / 180);

  // ── What moves ──────────────────────────────────────────────────────────────────────
  const drift = useSharedValue(0);
  const drop = useSharedValue(0);
  const flash = useSharedValue(0);
  const clouded = tone.cover >= 0.06;
  const falling = air.falling;
  const snowing = falling === 'snow';
  useEffect(() => {
    if (!moving) return;
    if (clouded) {
      // One crossing of the frame: four minutes in a breeze, under one in a gale.
      drift.set(0);
      drift.set(withRepeat(withTiming(1, { duration: 240_000 / (1 + wind / 3), easing: Easing.linear }), -1));
    }
    if (falling) {
      drop.set(0);
      drop.set(withRepeat(withTiming(1, { duration: snowing ? 5200 : 820, easing: Easing.linear }), -1));
    }
    return () => { cancelAnimation(drift); cancelAnimation(drop); };
  }, [moving, clouded, falling, snowing, wind, drift, drop]);
  const thunder = air.thunder;
  useEffect(() => {
    if (!moving || !thunder) { flash.set(0); return; }
    flash.set(withRepeat(withSequence(
      withDelay(4600, withTiming(0.6, { duration: 60 })), withTiming(0.05, { duration: 110 }),
      withTiming(0.4, { duration: 50 }), withTiming(0, { duration: 420 }),
    ), -1));
    return () => cancelAnimation(flash);
  }, [moving, thunder, flash]);

  // Rain leans with the wind; a still day falls straight. Snow leans more for less wind.
  const slant = clamp(push * wind * (snowing ? 0.07 : 0.035), -0.5, 0.5);
  const reach = Math.hypot(width, height) + TILE;
  const streaks = useMemo(() => {
    if (!falling || !width) return null;
    const amount = [0, 44, 84, 140][air.intensity]!;
    const span = reach * 1.3;
    // Harder rain is more of it and longer in the frame, never thicker: a streak is the
    // trace of a drop, and a wide one reads as a scratch on the picture.
    const length = 5 + air.intensity * 2;
    return {
      farRain: falling === 'snow' ? '' : fall(amount, 'l0 ' + length, span),
      nearRain: falling === 'snow' ? '' : fall(Math.round(amount * 0.5), 'l0 ' + length * 1.8, span),
      farSnow: falling === 'rain' ? '' : fall(Math.round(amount * 0.8), 'v0.2', span),
      nearSnow: falling === 'rain' ? '' : fall(Math.round(amount * 0.45), 'v0.2', span),
    };
  }, [falling, air.intensity, width, reach]);
  const farFall = useDerivedValue(() => [{ translateY: drop.get() * TILE }]);
  // The near layer falls two tiles in the time the far one falls one, and still loops.
  const nearFall = useDerivedValue(() => [
    { translateX: snowing ? Math.sin(drop.get() * Math.PI * 2) * 5 : 0 }, { translateY: drop.get() * TILE * 2 },
  ]);
  const flashOpacity = useDerivedValue(() => flash.get());
  const boltOpacity = useDerivedValue(() => (moving ? Math.min(1, flash.get() * 2.2) : 0.85));

  const moonPath = useMemo(() => {
    const r = 15;
    const g = crescentGeometry(r, moon.illumination);
    return Skia.PathBuilder.Make()
      .addArc(Skia.XYWHRect(-r, -r, r * 2, r * 2), 180, 180)
      .arcToOval(Skia.XYWHRect(-r, -g.terminatorHalfHeight, r * 2, g.terminatorHalfHeight * 2), 0, g.sweep, false)
      .close()
      .build();
  }, [moon.illumination]);

  const unit = Math.min(width / FRAME_W, height / FRAME_H);
  const bodyX = (azimuth: number) => width * (BODY_LEFT + (BODY_RIGHT - BODY_LEFT) * (across(azimuth) - 0.08) / 0.84);
  const bodyY = (altitude: number) => height * (HORIZON_Y - (HORIZON_Y - TOP_Y) * clamp(altitude / TOP_ALTITUDE) ** 0.8);
  const sunX = bodyX(sun.azimuth);
  const sunY = bodyY(sun.altitude);
  const moonX = bodyX(moon.azimuth);
  const moonY = bodyY(moon.altitude);
  // A covered sky shows the bodies as a pale smudge, then not at all.
  const cover = tone.cover;
  const through = 1 - clamp((cover - 0.35) / 0.55);
  const sunUp = sun.altitude > -1.5;
  const moonUp = moon.altitude > 0;
  // By day the Moon is a ghost of itself; it comes into its own as the sky darkens.
  const moonLight = clamp(0.3 + ramp(-sun.altitude, -4, 8) * 0.7) * through;
  // The low Sun reddens, and warms the horizon it is near.
  const low = 1 - clamp(sun.altitude / 8);
  const sunColour = mix(sky.sun, sky.ember, low * 0.75);
  const glow = clamp(1 - Math.abs(sun.altitude) / 9) * through;

  const horizonLine = height * HORIZON_Y;
  const land = (base: string, haze: number) => mix(mix(base, tone.horizon, haze), sky.night, dusk * 0.55);
  const litCloud = mix(sky.light, tone.horizon, low * 0.35);
  const cloudTop = mix(cover > 0.7 ? sky.cloud : litCloud, tone.zenith, dusk * 0.55 + (cover > 0.7 ? 0.15 : 0));
  const cloudBase = mix(cover > 0.7 ? sky.shadow : sky.cloud, tone.zenith, dusk * 0.6 + (air.thunder ? 0.3 : 0));
  const clouds = !clouded ? 0 : Math.min(CLOUD_SLOTS.length, Math.round(1 + cover * 5.2));

  return (
    // The sky's own colour under the canvas: what shows for the frame before Skia's first.
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: heaven.zenith }]} onLayout={({ nativeEvent }) => setSize(nativeEvent.layout)}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {width > 0 && height > 0 && (
        <Canvas style={StyleSheet.absoluteFill}>
          <Fill><LinearGradient start={vec(0, 0)} end={vec(0, horizonLine)} colors={[tone.zenith, tone.horizon]} /></Fill>

          {tone.stars > 0.03 && STARS.map((s, i) => (
            <Circle key={i} cx={s.x * width} cy={s.y * height} r={s.r} color={sky.light} opacity={s.a * tone.stars} />
          ))}

          {glow > 0.02 && (
            <Circle cx={sunX} cy={horizonLine} r={height * 0.62} opacity={glow}>
              <RadialGradient c={vec(sunX, horizonLine)} r={height * 0.62}
                colors={[hexToRgba(sunColour, 0.5), hexToRgba(sunColour, 0.16), hexToRgba(sunColour, 0)]} />
            </Circle>
          )}

          {sunUp && through > 0.02 && (
            <Group opacity={through}>
              <Circle cx={sunX} cy={sunY} r={76 * unit}>
                <RadialGradient c={vec(sunX, sunY)} r={76 * unit}
                  colors={[hexToRgba(sky.light, 0.32), hexToRgba(sunColour, 0.1), hexToRgba(sunColour, 0)]} />
              </Circle>
              <Circle cx={sunX} cy={sunY} r={27 * unit}>
                <LinearGradient start={vec(sunX, sunY - 27 * unit)} end={vec(sunX, sunY + 27 * unit)}
                  colors={[mix(sky.light, sunColour, low * 0.6), sunColour]} />
              </Circle>
            </Group>
          )}

          {moonUp && moonLight > 0.02 && (
            <Group opacity={moonLight} transform={[{ translateX: moonX }, { translateY: moonY }, { scale: unit * 1.05 }]}>
              <Circle cx={0} cy={0} r={15} color={mix(tone.zenith, sky.light, 0.14)} />
              <Group transform={[{ rotate: moon.limbAngle * Math.PI / 180 }]}>
                <Path path={moonPath} color={sky.light} />
              </Group>
            </Group>
          )}

          {/* An overcast deck: the top of the sky closes before the clouds under it do. */}
          {cover > 0.6 && (
            <Fill opacity={(cover - 0.6) * 1.6}>
              <LinearGradient start={vec(0, 0)} end={vec(0, height * 0.5)} colors={[hexToRgba(cloudBase, 0.85), hexToRgba(cloudBase, 0)]} />
            </Fill>
          )}

          {CLOUD_SLOTS.slice(0, clouds).map((slot, i) => (
            <Cloud key={i} index={i} slot={slot} width={width} height={height} unit={unit} drift={drift}
              heading={push < 0 ? -1 : 1} top={cloudTop} base={cloudBase} opacity={slot.far ? 0.72 : 0.95} />
          ))}

          <Group transform={[{ scaleX: width / FRAME_W }, { scaleY: height / FRAME_H }]}>
            <Path path={FAR_RIDGE} color={land(sky.ridge, 0.42)} />
            {air.fog && <Path path="M0 108H360V178H0Z"><LinearGradient start={vec(0, 108)} end={vec(0, 178)}
              colors={[hexToRgba(sky.cloud, 0), hexToRgba(sky.cloud, 0.7), hexToRgba(sky.cloud, 0.35)]} /></Path>}
            <Path path={NEAR_RIDGE} color={land(sky.shore, 0.2)} />
            <Path path={LAKE}>
              <LinearGradient start={vec(0, 175)} end={vec(0, 220)} colors={[mix(tone.horizon, sky.ridge, 0.25 + dusk * 0.3), land(sky.ridge, 0)]} />
            </Path>
          </Group>

          {/* The light on the water, under whichever body is casting it. */}
          {through > 0.25 && (sunUp ? sun.altitude < 40 : moonUp && sun.altitude < -4) && (
            <Group transform={[{ translateX: (sunUp ? sunX : moonX) - 274 * width / FRAME_W }, { scaleX: width / FRAME_W }, { scaleY: height / FRAME_H }]}
              opacity={through * (sunUp ? 0.5 * (1 - sun.altitude / 60) : 0.35 * moon.illumination + 0.08)}>
              <Path path="M257 178h31m-24 4h15m-33 4h33m-16 5h37m-43 5h28m-14 6h36" style="stroke" strokeWidth={2}
                strokeCap="round" color={sunUp ? mix(sky.light, sunColour, low * 0.7) : sky.light} />
            </Group>
          )}

          <Group transform={[{ scaleX: width / FRAME_W }, { scaleY: height / FRAME_H }]}>
            {air.fog && <Path path="M0 150H360V205H0Z"><LinearGradient start={vec(0, 150)} end={vec(0, 205)}
              colors={[hexToRgba(sky.cloud, 0), hexToRgba(sky.cloud, 0.5), hexToRgba(sky.cloud, 0)]} /></Path>}
            <Path path={SHORE} color={land(sky.shore, 0)} />
            <Path path={SPRUCES} color={land(sky.spruce, 0)} />
            {air.thunder && <Path path={BOLT} color={sky.sun} opacity={boltOpacity} />}
          </Group>

          {streaks && (
            <Group transform={[{ translateX: width / 2 }, { translateY: height / 2 }, { rotate: -slant }, { translateX: -reach * 0.65 }, { translateY: -reach / 2 - TILE }]}>
              <Group transform={farFall}>
                {!!streaks.farRain && <Path path={streaks.farRain} style="stroke" strokeWidth={0.8} strokeCap="round" color={sky.cloud} opacity={0.3} />}
                {!!streaks.farSnow && <Path path={streaks.farSnow} style="stroke" strokeWidth={2.2} strokeCap="round" color={sky.light} opacity={0.6} />}
              </Group>
              <Group transform={nearFall}>
                {!!streaks.nearRain && <Path path={streaks.nearRain} style="stroke" strokeWidth={1.2} strokeCap="round" color={sky.light} opacity={0.4} />}
                {!!streaks.nearSnow && <Path path={streaks.nearSnow} style="stroke" strokeWidth={3.6} strokeCap="round" color={sky.light} opacity={0.92} />}
              </Group>
            </Group>
          )}

          {air.thunder && <Fill color={sky.light} opacity={flashOpacity} />}
          {/* Under the words: a shade from the left that is gone before the Sun's half. */}
          <Fill><LinearGradient start={vec(0, 0)} end={vec(width * 0.8, 0)} colors={SHADE} /></Fill>
        </Canvas>
      )}
    </View>
  );
}

function ramp(n: number, from: number, to: number) {
  return clamp((n - from) / (to - from));
}

type CloudProps = {
  index: number;
  slot: (typeof CLOUD_SLOTS)[number];
  width: number; height: number; unit: number;
  drift: SharedValue<number>;
  heading: 1 | -1;
  top: string; base: string; opacity: number;
};

function Cloud({ index, slot, width, height, unit, drift, heading, top, base, opacity }: CloudProps) {
  const scale = slot.scale * unit * 1.05;
  const span = width + CLOUD_W * scale;
  // The near layer crosses twice while the far one crosses once. Whole crossings, so the
  // moment the clock wraps every cloud is back where it began.
  const laps = slot.far ? 1 : 2;
  const transform = useDerivedValue(() => {
    const travelled = (slot.x * span + heading * drift.get() * span * laps) % span;
    return [{ translateX: (travelled < 0 ? travelled + span : travelled) - CLOUD_W * scale }, { translateY: slot.y * height }, { scale }];
  });
  return (
    <Group transform={transform} opacity={opacity}>
      <Path path={CLOUDS[index % CLOUDS.length]!}>
        <LinearGradient start={vec(0, 0)} end={vec(0, 55)} colors={[top, base]} />
        <BlurMask blur={slot.far ? 2.4 : 1.2} style="normal" />
      </Path>
    </Group>
  );
}

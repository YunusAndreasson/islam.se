// The map's floating navigation, replacing the old single hamburger. Bönetider is home, so
// the things you reach for live right on it as glanceable controls: a ROW OF INSTRUMENTS on
// the left — the live Qibla compass and, beside it, the Moon at tonight's phase — and the
// search and settings discs on the RIGHT, pinned just below the safe-area top, with one map action
// beside it only when there is one to take (see MapAction). Each opens its
// screen as a sheet you dismiss back to the map (see the root _layout's modal
// presentation). `box-none` everywhere so the map stays draggable across the whole top
// edge — only the button targets intercept touches.
//
// Theming: Apple Maps-style, the discs take their light/dark axis from the OS palette
// (useColors), and that axis never follows the sun — see PrayerDock for why the sun-driven
// theme flip was retired and stays retired. What DOES follow the sun is the glass they are
// painted on: theme/skyChrome hands every card on the map one shared ground colour, so a disc
// belongs to the sky behind it at every hour. Shared, because these four discs sampling their
// own backdrops is exactly how the left and right ones came to disagree at dawn.
import type { Href } from 'expo-router';
import { spoken, type Weather } from '@/lib/weather/forecast';
import { useMapNavigate } from './useMapNavigate';
import { useEffect, useRef } from 'react';
import { AccessibilityInfo, StyleSheet, View, type ViewInstance } from 'react-native';
import Animated, { FadeIn, FadeOut, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSettings } from '@/lib/settings/context';
import { motion } from '@/theme/tokens';
import { RESTING_TINT, SKY_TINT } from '@/components/ui/GlassSurface';
import { useColors } from '@/theme/useColors';
import { CompassButton } from './CompassButton';
import { GlassRoundButton } from './GlassRoundButton';
import { useNavMetrics } from './metrics';
import { MoonButton } from './MoonButton';
import { Icon, type IconName } from '@/components/ui/Icon';

// The disc diameter, the mark inside it and the lane below the row all live in
// ./metrics — they scale with the reader's text size, and the map's floating cards
// measure against the same numbers.

/**
 * The one camera action the disc beside the cog offers, when there is one:
 * - `reset` — the map is off its home view: "Återställ kartan – visa hela Sverige".
 * - `locate` — the map is home, but the reader's position lies outside it (abroad), so their
 *   dot is not on screen: "Visa min position".
 * Nothing at all for a reader in Sweden looking at the home view, which already shows them.
 * One prop rather than a callback plus a flag, so the two can never disagree.
 */
export interface MapAction {
  kind: 'reset' | 'locate';
  onPress: () => void;
}

const MAP_ACTION_APPEARANCE = {
  reset: {
    label: 'Återställ kartan – visa hela Sverige',
    icon: 'mapOverview',
    rim: 'accent',
    ink: 'accent',
    handoffFocus: true,
  },
  locate: {
    label: 'Visa min position',
    icon: 'myLocation',
    rim: 'hairline',
    ink: 'ink',
    handoffFocus: false,
  },
} satisfies Record<MapAction['kind'], {
  label: string;
  icon: IconName;
  rim: keyof ReturnType<typeof useColors>;
  ink: keyof ReturnType<typeof useColors>;
  handoffFocus: boolean;
}>;

/** `gpuReady` is handed to the Moon disc, the one Skia canvas in the nav — see MoonButton. */
export function MapNav({
  active,
  weather,
  weatherHref,
  action,
  onLookup,
  gpuReady,
}: {
  active: boolean;
  weather?: Weather;
  /** The Väder screen, with the town and the instant the map is showing. */
  weatherHref?: Href;
  action?: MapAction;
  onLookup?: () => void;
  gpuReady: boolean;
}) {
  const navigate = useMapNavigate();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  // A screen reader's focus sits on "Återställ kartan" when it is activated, and the disc is
  // gone the moment the camera lands home. Left alone, focus falls to the top of the screen
  // or nowhere, so it is handed to the cog: the control that took the disc's place in the
  // row. Only after a PRESS — a disc that leaves because the reader panned home by hand had
  // no focus to lose.
  const cogRef = useRef<ViewInstance>(null);
  const resetPressed = useRef(false);
  const kind = action?.kind;
  useEffect(() => {
    if (kind === 'reset') return;
    if (kind === undefined && resetPressed.current && cogRef.current) {
      AccessibilityInfo.sendAccessibilityEvent(cogRef.current, 'focus');
    }
    // A reset that lands on 'locate' (a reader abroad) keeps the SAME disc mounted, with a
    // new label, so focus stays where it was and there is nothing to hand over.
    resetPressed.current = false;
  }, [kind]);
  const c = useColors();
  // Discs take their ground from the sky, like the dock below them (theme/skyChrome).
  const { settings } = useSettings();
  const metrics = useNavMetrics();
  const appearance = action && MAP_ACTION_APPEARANCE[action.kind];
  const top = insets.top;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <View style={[styles.left, { top }]} pointerEvents="box-none">
        <CompassButton active={active} />
        {/* Optional, like the map's other two layers. Hiding it leaves the row one disc
            wide; nothing else measures from the row's WIDTH, so the lane below and the
            chip in it are unaffected either way. */}
        {settings.showMoon && <MoonButton active={active} gpuReady={gpuReady} />}
        {weather && weatherHref && (
          <GlassRoundButton metrics={metrics} target="nav" tint={SKY_TINT} tintOpacity={RESTING_TINT} rim={c.hairline}
            accessibilityLabel="Väder" accessibilityValue={spoken(weather)} onPress={() => navigate(weatherHref)}>
            <Icon name={weather.icon} size={metrics.glyph} color={c.ink} />
          </GlassRoundButton>
        )}
      </View>
      <View style={[styles.right, { top }]} pointerEvents="box-none">
        {/* Only when there is an action to take (see MapAction). This disc used to live here
            permanently as "Visa min position" with the `myLocation` glyph — which on iOS is
            an arrow in a circle, and one disc-width from the qibla arrow read as a second
            compass (2026-09-19, user feedback). For a reader in Sweden it only zoomed to a
            dot the home view already shows, which a pinch does too; with no location it sent
            the reader to "Välj ort", which the dock offers itself. For a reader ABROAD it
            is the only way to their dot short of panning across a continent, so it stays
            for them — as a map PIN (`place`), a glyph that names a spot rather than a
            direction. It sits to the LEFT of the cog, so the cog never moves.

            `accent` is the app's "this is a verb" ink (see PrayerDock's "Välj ort" rule) —
            spent here, not `highlight`, because that gold is reserved for the one "this is
            live right now" state per screen (CompassButton's lock, the dock's next prayer)
            and a second gold control would compete with it rather than read as its own
            thing. Only the reset carries the accent rim: it undoes something the reader
            did, where locate is an ordinary way in. */}
        {onLookup && (
          <GlassRoundButton
            metrics={metrics}
            target="nav"
            tint={SKY_TINT}
            tintOpacity={RESTING_TINT}
            rim={c.hairline}
            accessibilityLabel="Sök bönetider på en annan ort"
            onPress={() => {
              onLookup();
              navigate('/sok-plats');
            }}
          >
            <Icon name="search" size={metrics.glyph} color={c.ink} />
          </GlassRoundButton>
        )}
        {action && appearance && (
          <Animated.View
            entering={reduceMotion ? undefined : FadeIn.duration(motion.base)}
            exiting={reduceMotion ? undefined : FadeOut.duration(motion.fast)}
          >
            <GlassRoundButton
              metrics={metrics}
              target="nav"
              tint={SKY_TINT}
              tintOpacity={RESTING_TINT}
              rim={c[appearance.rim]}
              accessibilityLabel={appearance.label}
              onPress={() => {
                resetPressed.current = appearance.handoffFocus;
                action.onPress();
              }}
            >
              <Icon
                name={appearance.icon}
                size={metrics.glyph}
                color={c[appearance.ink]}
              />
            </GlassRoundButton>
          </Animated.View>
        )}
        <GlassRoundButton
          ref={cogRef}
          metrics={metrics}
          target="navEnd"
          tint={SKY_TINT}
          tintOpacity={RESTING_TINT}
          rim={c.hairline}
          accessibilityLabel="Inställningar"
          onPress={() => navigate('/installningar')}
        >
          {/* Same disc and same mark as the compass opposite, at every text size. */}
          <Icon name="settings" size={metrics.glyph} color={c.ink} />
        </GlassRoundButton>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  left: { position: 'absolute', start: 0, flexDirection: 'row' },
  right: { position: 'absolute', end: 0, flexDirection: 'row' },
});

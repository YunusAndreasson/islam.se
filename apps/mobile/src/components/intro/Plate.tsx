// The frame a first-run picture sits in, with the thing it is a picture OF laid on top: the
// notification on the reminders plate, the widget on the home-screen plate.
//
// The pictures are painted for this frame (assets/first-run): a winter afternoon in the app's
// own blues with one brass light, and the same place repainted at night for the dark theme.
// The frame adds nothing to them: no scrim, no wash, no gradient.
import { type ReactNode, useState } from 'react';
import { Image, type ImageSourcePropType, type StyleProp, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';

import { radius, space } from '@/theme/tokens';
import { useActiveScheme, useColors } from '@/theme/useColors';

export type PlateScene = 'reminders' | 'widget';

// Each file is cut with its subject in the upper two fifths; the lower part is the quiet
// foreground the notification or the widget lies on. `ratio` is the file's own (the widget's
// is the taller, as the widget is).
const PLATES: Record<PlateScene, { ratio: number; sky: number; skyShort: number; skyTight: number; light: ImageSourcePropType; dark: ImageSourcePropType }> = {
  reminders: { ratio: 1100 / 825, sky: 124, skyShort: 104, skyTight: 64, light: require('../../../assets/first-run/plate-reminders.webp'), dark: require('../../../assets/first-run/plate-reminders-dark.webp') },
  widget: { ratio: 1100 / 840, sky: 110, skyShort: 96, skyTight: 12, light: require('../../../assets/first-run/plate-widget.webp'), dark: require('../../../assets/first-run/plate-widget-dark.webp') },
};
// `sky` is how much of the picture stands clear above what is laid on it: down to the last
// light on the horizon, or the lit window. A little less on a short screen.
const SHORT_WINDOW = 700;
const LARGE_TEXT = 1.15;

export function Plate({ scene, children, crowded, style }: {
  scene: PlateScene; children?: ReactNode;
  /** A good deal stands under the plate (the widget's three steps): it gives up sky a size
   *  early, so the beat's button stays on a short screen. */
  crowded?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const c = useColors();
  const scheme = useActiveScheme();
  const plate = PLATES[scene];
  const picture = plate[scheme === 'dark' ? 'dark' : 'light'];
  const { height, fontScale } = useWindowDimensions();
  // A short window with enlarged text has no room for sky: the action under the plate would
  // fall below the fold, and reaching it matters more than the picture's upper strip.
  const tight = fontScale > LARGE_TEXT || !!crowded;
  const sky = height >= SHORT_WINDOW ? (tight ? plate.skyShort : plate.sky) : tight ? plate.skyTight : plate.skyShort;
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  return (
    <View
      onLayout={e => {
        const { width, height } = e.nativeEvent.layout;
        setFrame(old => (old.width === width && old.height === height ? old : { width, height }));
      }}
      style={[styles.frame, { paddingTop: sky, backgroundColor: c.paperSunken, borderColor: c.hairline }, style]}
    >
      {frame.width > 0 && (
        <Image
          testID={`plate-${scene}`}
          accessible={false}
          source={picture}
          resizeMode="cover"
          // Hung from the top edge at the plate's width, so the horizon keeps its place however
          // tall the content below grows. A plate taller than the picture widens it past the
          // sides instead of leaving a bare strip under it.
          style={[styles.picture, { height: Math.max(frame.height, frame.width / plate.ratio) }]}
        />
      )}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, padding: space.md, justifyContent: 'flex-end' },
  // A bundled image carries its own size: `auto` hands the width to the two edges.
  picture: { position: 'absolute', top: 0, left: 0, right: 0, width: 'auto' },
});

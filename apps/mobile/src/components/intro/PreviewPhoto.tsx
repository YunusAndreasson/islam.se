import { Image, type ImageSourcePropType, StyleSheet } from 'react-native';

import { useActiveScheme } from '@/theme/useColors';

// The first run's plates (assets/first-run, see ./Plate), filling the preview frames outside
// it. The widget plate follows the theme. The reminders plate is the night one in both
// themes: ReminderPreview lays white text over it.
//
// A bundled Image supplies its own dimensions. Let Yoga resolve both dimensions
// from the four edges of the unpadded, rounded parent, including at large text sizes.
const remindersPlate: ImageSourcePropType = require('../../../assets/first-run/plate-reminders-dark.webp');
const photos: Record<'widget' | 'reminders', { light: ImageSourcePropType; dark: ImageSourcePropType }> = {
  widget: {
    light: require('../../../assets/first-run/plate-widget.webp'),
    dark: require('../../../assets/first-run/plate-widget-dark.webp'),
  },
  reminders: { light: remindersPlate, dark: remindersPlate },
};
export function PreviewPhoto({ testID, scene }: { testID: string; scene: keyof typeof photos }) {
  const scheme = useActiveScheme();
  return <Image testID={testID} accessible={false} source={photos[scene][scheme === 'dark' ? 'dark' : 'light']}
    resizeMode="cover" style={[StyleSheet.absoluteFill, styles.photo]} />;
}

const styles = StyleSheet.create({ photo: { width: 'auto', height: 'auto' } });

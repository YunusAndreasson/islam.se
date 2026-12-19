import { Image, StyleSheet } from 'react-native';

// A bundled Image supplies its own dimensions. Let Yoga resolve both dimensions
// from the four edges of the unpadded, rounded parent, including at large text sizes.
const photos = {
  widget: require('../../../assets/first-run/lake.webp'),
  reminders: require('../../../assets/first-run/evening.webp'),
  alarm: require('../../../assets/first-run/wake.webp'),
};
export function PreviewPhoto({ testID, scene }: { testID: string; scene: keyof typeof photos }) {
  return <Image testID={testID} accessible={false} source={photos[scene]}
    resizeMode="cover" style={[StyleSheet.absoluteFill, styles.photo]} />;
}

const styles = StyleSheet.create({ photo: { width: 'auto', height: 'auto' } });

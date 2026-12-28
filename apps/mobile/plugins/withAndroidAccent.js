// The app's own accent in the parts Android draws: the buttons of a dialog, the marking of
// selected text. Without it they come in AppCompat's teal, a colour found nowhere else in the app.
const { AndroidConfig, withAndroidColors, withAndroidColorsNight, withAndroidStyles } = require('expo/config-plugins');

// `accent` in src/theme/tokens.ts, light and dark. The test compares them.
const ACCENT = { light: '#33437a', dark: '#adbcf8' };

const setColor = (xml, value) => AndroidConfig.Colors.assignColorValue(xml, { name: 'colorAccent', value });

const useAccent = (xml) => AndroidConfig.Styles.assignStylesValue(xml, {
  add: true,
  parent: AndroidConfig.Styles.getAppThemeGroup(),
  name: 'colorAccent',
  value: '@color/colorAccent',
});

module.exports = function withAndroidAccent(config) {
  config = withAndroidColors(config, (android) => {
    android.modResults = setColor(android.modResults, ACCENT.light);
    return android;
  });
  config = withAndroidColorsNight(config, (android) => {
    android.modResults = setColor(android.modResults, ACCENT.dark);
    return android;
  });
  return withAndroidStyles(config, (android) => {
    android.modResults = useAccent(android.modResults);
    return android;
  });
};
Object.assign(module.exports, { ACCENT, setColor, useAccent });

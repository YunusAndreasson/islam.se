const { expect, it } = require('@jest/globals');
const { readFileSync } = require('node:fs');

const { expo } = require('../app.json');
const { basemapGroundFor } = require('../src/lib/map/nordicStyle');

const pluginOptions = name => expo.plugins.find(entry => entry[0] === name)[1];

// iOS shows the locale's text and falls back to Info.plist's. A text changed in one place only
// would say something else in the other, or Swedish on a phone set to English.
it('asks for the position and the alarm with the same words everywhere, in both languages', () => {
  const { sv, en } = expo.locales;
  expect(sv.ios).toEqual({
    NSLocationWhenInUseUsageDescription: pluginOptions('expo-location').locationWhenInUsePermission,
    NSAlarmKitUsageDescription: expo.ios.infoPlist.NSAlarmKitUsageDescription,
  });
  expect(Object.keys(en.ios)).toEqual(Object.keys(sv.ios));
  for (const text of Object.values(en.ios)) expect(text).not.toMatch(/[åäö]/i);
});

it('declares the app group’s defaults in the privacy manifest', () => {
  const { mergePrivacyInfo } = require('@expo/config-plugins/build/ios/PrivacyInfo');
  // What the Expo template and the pods already declare.
  const existing = { NSPrivacyAccessedAPITypes: [{
    NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults', NSPrivacyAccessedAPITypeReasons: ['CA92.1'],
  }] };
  expect(mergePrivacyInfo(existing, expo.ios.privacyManifests).NSPrivacyAccessedAPITypes).toEqual([{
    NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults', NSPrivacyAccessedAPITypeReasons: ['CA92.1', '1C8F.1'],
  }]);
});

it('offers the same widget choices on iPhone and Android', () => {
  const { values } = pluginOptions('expo-widgets').widgets[0].ios.configuration.parameters.detail;
  const dialog = readFileSync('modules/prayer-widget/android/src/main/java/se/islam/widget/WidgetDetailActivity.kt', 'utf8');
  const list = key => `arrayOf(${values.map(choice => `"${choice[key]}"`).join(', ')})`;
  expect(dialog).toContain(list('value'));
  expect(dialog).toContain(list('name'));
});

// The app opens on the map, so the launch screen is the map's own land. iOS wants nothing on it;
// Android always shows a splash, and an empty one looks like an app that has hung.
it('launches on the colour of the map, with the mark on Android only', () => {
  const splash = pluginOptions('expo-splash-screen');
  expect(splash.backgroundColor).toBe(basemapGroundFor('light'));
  expect(splash.dark.backgroundColor).toBe(basemapGroundFor('dark'));
  expect(splash).not.toHaveProperty('image');
  expect(splash.android.image).toBe('./assets/images/splash-icon.png');
  expect(splash.android.dark.image).toBe('./assets/images/splash-icon-dark.png');
});

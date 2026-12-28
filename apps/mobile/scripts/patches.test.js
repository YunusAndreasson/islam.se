// The patches in patches/ change behaviour no type or test elsewhere would miss: a version
// bump that drops one silently puts the old behaviour back. Each is pinned here by the one
// line that carries it, read from the INSTALLED package.
const { it, expect } = require('@jest/globals');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const installed = path => readFileSync(join(__dirname, '../node_modules', path), 'utf8');

it.each([
  ['the compass follows the screen, not the device', 'expo-location/android/src/main/java/expo/modules/location/LocationModule.kt',
    /getOrientation\(remapToScreen\(rotationMatrix\), orientation\)/],
  ['background times need no network on Android', 'expo-background-task/android/src/main/java/expo/modules/backgroundtask/BackgroundTaskScheduler.kt',
    /setRequiredNetworkType\(NetworkType\.NOT_REQUIRED\)/],
  ['a run queued before that is replaced', 'expo-background-task/android/src/main/java/expo/modules/backgroundtask/BackgroundTaskScheduler.kt',
    /constraints\.requiredNetworkType == NetworkType\.NOT_REQUIRED/],
  ['background times need no network on iOS', 'expo-background-task/ios/BackgroundTaskScheduler.swift',
    /requiresNetworkConnectivity = false/],
  ['prayer alerts are reminders to Do Not Disturb', 'expo-notifications/android/src/main/java/expo/modules/notifications/notifications/presentation/builders/ExpoNotificationBuilder.kt',
    /== "prayer-times"\) \{\s+builder\.setCategory\(NotificationCompat\.CATEGORY_REMINDER\)/],
  ['one day of the Sun is computed once (cjs)', 'adhan/lib/cjs/SolarTime.js', /this\.solar = solarDay\(julianDay\)/],
  ['one day of the Sun is computed once (esm)', 'adhan/lib/esm/SolarTime.js', /this\.solar = solarDay\(julianDay\)/],
  ['the widget counts down in minutes', '@expo/ui/ios/TextView.swift',
    /\.timer\(countingDownIn: lower\.\.<upper, maxPrecision: \.seconds\(60\)\)/],
  ['an icon is drawn at once when its font is there', 'expo-symbols/build/SymbolView.js', /useState\(\(\)=>isLoaded\(font\.name\)\)/],
])('%s', (_what, path, line) => {
  expect(installed(path)).toMatch(line);
});

// .textVariant(.sizeDependent) came with 1.3.40, and from then on the countdown was reported
// without its font and colour on the iPhone, also when the text carried both itself (1.3.41).
it('leaves the widget countdown in its own font and colour', () => {
  expect(installed('@expo/ui/ios/TextView.swift')).not.toMatch(/textVariant/);
});

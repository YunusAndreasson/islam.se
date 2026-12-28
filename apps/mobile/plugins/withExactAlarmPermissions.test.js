const { expect, it } = require('@jest/globals');
const { scopeExactAlarms } = require('./withExactAlarmPermissions');
const { expo } = require('../app.json');

it('requests only one exact alarm permission per Android version, even on repeated prebuilds', () => {
  const manifest = { 'uses-permission': expo.android.permissions.map(name => ({ $: { 'android:name': name } })) };
  scopeExactAlarms(manifest);
  scopeExactAlarms(manifest);
  expect(manifest['uses-permission'].filter(entry => entry.$['android:name'].endsWith('_EXACT_ALARM'))).toEqual([
    { $: { 'android:name': 'android.permission.USE_EXACT_ALARM' } },
    { $: { 'android:name': 'android.permission.SCHEDULE_EXACT_ALARM', 'android:maxSdkVersion': '32' } },
  ]);
});

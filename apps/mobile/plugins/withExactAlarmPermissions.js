const { withAndroidManifest } = require('expo/config-plugins');

// Android 12 and 12L require the older special access. Starting with API 33
// the core prayer alarm uses USE_EXACT_ALARM alone.
function scopeExactAlarms(manifest) {
  const permissions = manifest['uses-permission'] ??= [];
  const schedule = 'android.permission.SCHEDULE_EXACT_ALARM';
  let fallback = permissions.find(entry => entry.$['android:name'] === schedule);
  if (!fallback) {
    fallback = { $: { 'android:name': schedule } };
    permissions.push(fallback);
  }
  fallback.$['android:maxSdkVersion'] = '32';
}

module.exports = function withExactAlarmPermissions(config) {
  return withAndroidManifest(config, android => {
    scopeExactAlarms(android.modResults.manifest);
    return android;
  });
};
module.exports.scopeExactAlarms = scopeExactAlarms;

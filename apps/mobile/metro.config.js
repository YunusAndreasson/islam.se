// Expo's default Metro config, wrapped by Sentry. The wrapper stamps every bundle and its
// source map with a shared debug ID, which is how Sentry matches a minified stack trace to the
// map uploaded for it — by the native build phase for store builds, and by
// `pnpm sentry:sourcemaps` after an OTA update.
const { getSentryExpoConfig } = require('@sentry/react-native/metro');

module.exports = getSentryExpoConfig(__dirname, {
  // Session replay and the feedback form of Sentry's browser SDK. Neither runs in a native
  // app, but @sentry/browser exports both, and only an explicit `false` leaves them out.
  includeWebReplay: false,
  includeWebFeedback: false,
});

const { readdirSync } = require('node:fs');
const { collectCoverageFrom, coverageThreshold } = require('../../jest.config');

// Existing exclusions include native adapters, UI, generated data and legacy modules.
// New library code must be explicitly classified so a new calculation cannot disappear.
const exclusions = [
  'about/index.ts',
  'adhan-audio.ts',
  'analytics/events.ts',
  'analytics/first-open.ts',
  'analytics/index.ts',
  'analytics/permission-events.ts',
  'analytics/return-setup.ts',
  'analytics/useAppAnalytics.ts',
  'analytics/useReturnSetup.ts',
  'analytics/useScreenViews.ts',
  'burial-grounds/index.ts',
  'device-zone.ts',
  'haptics.ts',
  'hints.ts',
  'intro-context.tsx',
  'location-hint.ts',
  'location/context.tsx',
  'location/gps-cache.ts',
  'location/permission.ts',
  'location/place-search.tsx', // React provider for the native place picker
  'location/request.ts',
  'map/camera-bounds.ts',
  'map/dev-hooks.ts',
  'map/line-hit.ts',
  'map/nearestHit.ts',
  'map/nordicStyle.ts',
  'map/useSolarRenderNow.ts',
  'moon/ephemeris.ts',
  'moon/hilal.ts',
  'moon/useMoon.ts',
  'mosques/directions.ts',
  'mosques/index.ts',
  'mosques/report.ts',
  'notification-handlers.ts',
  'notification-hint.ts',
  'notification-refresh.ts',
  'notification-routing.ts',
  'notifications-permission.ts',
  'notifications.ts',
  'places/data.ts',
  'refresh-prayer-surfaces.ts',
  'reminder-failure.ts',
  'reminder-trouble.ts',
  'report-problem.ts',
  'sentry.ts',
  'settings/context.tsx',
  'settings/options.ts',
  'settings/types.ts',
  'settings/usePrayerPreview.ts',
  'solar/sky-chrome.ts',
  'splash.tsx',
  'storage.ts',
  'system-settings.ts',
  'timeline-warp.ts',
  'useAim.ts',
  'useSentryBreadcrumbs.ts',
  'zone-time.ts',
];

test('every library module has a coverage decision', () => {
  const modules = readdirSync('src/lib', { recursive: true })
    .filter(path => /\.tsx?$/.test(path) && !/\.(test|spec|d)\.tsx?$/.test(path))
    .map(path => path.replaceAll('\\', '/'));
  const gated = collectCoverageFrom.filter(path => path.startsWith('src/lib/'))
    .map(path => path.slice('src/lib/'.length));
  expect([...gated, ...exclusions].sort()).toEqual(modules.sort());
});

test('coverage thresholds stay at or above the established minimum', () => {
  const floors = { branches: 90, functions: 97, lines: 97, statements: 95 };
  for (const [metric, floor] of Object.entries(floors)) {
    expect(coverageThreshold.global[metric]).toBeGreaterThanOrEqual(floor);
  }
});

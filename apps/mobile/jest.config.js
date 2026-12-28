// Jest configuration for the mobile app. Lifted out of package.json once the coverage
// gate landed (the config outgrew a comfortable inline block) and so Stryker's jest-runner
// has a dedicated config file to point at. Preset + setup are unchanged from before.
/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  // Every run in Europe/Stockholm, whatever the machine's zone (see the file).
  globalSetup: '<rootDir>/jest.global-setup.js',
  setupFiles: ['<rootDir>/jest.setup.js'],
  // Reanimated's own Jest support (its resolver + setUpTests), in place of a hand-written
  // mock of the library. See jest.resolver.js and jest.setup-after-env.js.
  resolver: '<rootDir>/jest.resolver.js',
  // site-parity.test.ts runs the site's own code, which asks for adhan from apps/web. CI installs
  // the app's packages alone, so what is not found there is looked for here.
  modulePaths: ['<rootDir>/node_modules'],
  setupFilesAfterEnv: ['<rootDir>/jest.setup-after-env.js'],
  // fast-check 5 and its pure-rand 8 ship ESM only, and Jest 30 loads require(esm) only
  // under --experimental-vm-modules: let Babel compile them like the preset's own list.
  transformIgnorePatterns: [
    ...require('jest-expo/jest-preset').transformIgnorePatterns.map((pattern) =>
      pattern.startsWith('/node_modules/(?!(') ? pattern.replace('/node_modules/(?!(', '/node_modules/(?!(fast-check|pure-rand|') : pattern,
    ),
  ],
  // Half the cores, not all but one. The whole-map suites (screens, day-navigation, the soft-ask
  // and lesson tests) each mount the full map and run 15–20 s alone. With a worker per core they
  // compete with each other as well as with whatever else the machine is doing, and run past
  // their time budgets: that stopped the release preflight three times on timing alone. CI's
  // small runners keep at least one worker.
  maxWorkers: '50%',
  // Coverage gates ONLY the pure, deterministic correctness core — the same modules
  // Stryker mutates. This is deliberate: these files are where a silent miscalculation
  // hides, and where 100%-meaningful coverage is achievable. IO/native/data glue
  // (useAim, about link launchers, the giant nordicStyle literal, GPS/settings
  // context providers, generated place data) is intentionally NOT gated here — folding
  // it in would let untested native glue dilute the number and reward shallow coverage.
  // It's an explicit allow-list, not a wildcard, so adding a new pure module is a
  // conscious decision to hold it to this bar.
  collectCoverageFrom: [
    'src/lib/coordinates.ts',
    'src/lib/fajr-alarm.ts',
    'src/lib/intro.ts',
    // What analytics may say, and when an open counts: the place where a coarse state could
    // quietly become a precise one, and where a background launch could become a user.
    'src/lib/analytics/properties.ts',
    'src/lib/analytics/lifecycle.ts',
    // What a crash report's trail may hold: the allow-list that keeps the reader's position
    // (console coordinates, tile URLs, touches) out of every report sent to Sentry.
    'src/lib/sentry-breadcrumbs.ts',
    'src/lib/prayer-times.ts',
    'src/lib/prayer-preview.ts',
    'src/lib/prayer-summary.ts',
    'src/lib/reporting.ts',
    'src/lib/first-run.ts',
    'src/lib/first-run-flow.ts',
    'src/lib/night-times.ts',
    'src/lib/settings/high-latitude.ts',
    'src/lib/map/home-frame.ts',
    // What every alert says, shared with the Live Activity's stale view.
    'src/lib/alert-copy.ts',
    'src/lib/day-line.ts',
    'src/lib/useAnnouncement.ts',
    'src/lib/hijri.ts',
    'src/lib/umm-al-qura.ts',
    // The Moon. Every one of these is pure and deterministic — the phase bands, the day
    // marks, the crescent geometry, Odeh's criterion and the sentences built from them —
    // and each is a place a silent miscalculation reaches the reader as a confident claim
    // about the sky. lib/moon/ephemeris and lib/moon/hilal are deliberately NOT here: they
    // are the astronomy-engine glue, held instead by their own external-reference anchors
    // (ephemeris.anchors.test.ts, hilal.test.ts), where the thing worth proving is that we
    // call the library correctly rather than that every line ran.
    'src/lib/moon/month.ts',
    'src/lib/moon/phase.ts',
    'src/lib/moon/readout.ts',
    'src/lib/moon/shape.ts',
    'src/lib/moon/visibility.ts',
    // The instrument's own maths — how far off, which way to turn, may this reading be
    // trusted. It used to live in qibla.ts and was gated as part of it; splitting the file
    // must not quietly drop it off this list, because it is the module where a sign error
    // sends a reader the opposite way with full confidence.
    'src/lib/aim.ts',
    'src/lib/qibla.ts',
    'src/lib/relative-day.ts',
    'src/lib/places/nearest.ts',
    'src/lib/location/resolve.ts',
    'src/lib/settings/store.ts',
    'src/lib/settings/compute-signature.ts',
    'src/lib/settings/reminder-intent.ts',
    'src/lib/settings/useSettingsClock.ts',
    'src/lib/map/label-place.ts',
    'src/lib/weather/forecast.ts',
    'src/lib/weather/hourly.ts',
    'src/lib/weather/useWeather.ts',
    // What the weather screen SAYS and what its sky is coloured by. All pure: the sentences
    // about the hours ahead and the walk to a prayer, the day's occasions, the cloud over a
    // crescent evening, when a duʿāʾ is offered, and the sky model keyed on the prayer angles.
    'src/lib/weather/adhkar.ts',
    'src/lib/weather/derive.ts',
    'src/lib/weather/hilal-sky.ts',
    'src/lib/weather/occasions.ts',
    'src/lib/weather/sky-model.ts',
    'src/lib/weather/summary.ts',
    'src/lib/moon/hilal-watch.ts',
    'src/widget/payload.ts',
    'src/widget/timeline.ts',
    // What the Android widget is handed and which entry it shows: the guard against a home
    // screen naming a prayer that has passed.
    'src/widget/android-snapshot.ts',
    'src/lib/map/projection.ts',
    'src/lib/map/projection-guard.ts',
    'src/lib/map/map-diagnostics.ts',
    'src/lib/map/offline.ts',
    // Where a prayer line is drawn, how far it has drifted and where its pill and taps
    // land: three consumers, one module, so a disagreement between them is a red test.
    'src/lib/map/line-geometry.ts',
    'src/lib/map/segment-bounds.ts',
    'src/lib/map/layer-slots.ts',
    'src/lib/map/scrub-pipeline.ts',
    // What a tap on a prayer line says, and which town and which day it may say it about.
    'src/lib/map/line-answer.ts',
    // The rest of the map's pure core: where a line may be drawn in float32, how often the
    // drawing clock samples, where a label and the visible stretch of a line fall, the dust
    // curves, the lean-in, camera travel and the scrubber's grab.
    'src/lib/map/path-precision.ts',
    'src/lib/map/map-motion.ts',
    'src/lib/map/solar-render-clock.ts',
    'src/lib/map/visible-line.ts',
    'src/lib/map/visible-line-label.ts',
    'src/lib/map/dust.ts',
    'src/lib/map/approach.ts',
    'src/lib/map/camera-travel.ts',
    'src/lib/map/scrub-grab.ts',
    'src/lib/solar/sun.ts',
    'src/lib/solar/field.ts',
    'src/lib/solar/contour.ts',
    'src/lib/solar/palette.ts',
    'src/lib/solar/sky-track.ts',
    'src/lib/solar/twilight.ts',
    'src/lib/solar/useSolarClock.ts',
    'src/lib/useDayStepper.ts',
    'src/lib/useHapticFeedback.ts',
    'src/lib/solar/grid-cache.ts',
  ],
  coverageThreshold: {
    // Calibrated just below the current measured coverage so the gate locks in what the
    // suite proves today and fails loudly on a regression — without being red on day one.
    // Raise these as coverage climbs; never lower them to make a red build pass.
    global: { branches: 90, functions: 97, lines: 97, statements: 95 },
  },
};

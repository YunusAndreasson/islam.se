# Mobile library audit • 1.3.14

Reviewed the production manifest, resolved packages, native projects, widget patch, app entry points and tests on 12 December 2026. Priority reflects reader benefit and failure impact. Cost is relative engineering effort, including platform validation.

## Decisions for the prayer map

| Priority and cost | Evidence | Decision and verification |
| --- | --- | --- |
| P0 • medium • expo-widgets 58.0.31 and @expo/ui 58.1.0 | Both home widgets exposed one destination despite already presenting a full schedule. The iOS renderer supports LinkView. Android uses a local RemoteViews provider with size negotiation, alarms and clock and zone recovery. | Add a destination per resolved prayer on medium and large layouts. Keep the root link and countdown contract. Retain the Android provider until an alternative passes resize, reboot, time-change, expiry and pinning tests. |
| P0 • medium • Expo Router 58.0.34 and adhan 4.4.6 | The old exact-time setter clamped to the displayed day. A late northern Maghrib could become midnight. | Resolve the widget's schedule date and key locally. Preview the actual event instant on its own civil day. Keep onboarding, discard stale dates, use the saved place and exclude sunrise from prayer stepping. No location or calculated time in links. |
| P0 • medium • Gesture Handler 3.3.0 | Vertical dock dragging, a horizontal scrubber and month buttons existed. Sideways summary movement had no action. The picker uses a separate native modal. | Race horizontal and vertical pans on the summary. Give the modal a gesture root. Require a clear horizontal movement or flick, reverse direction for RTL, ignore cancellations and preserve the original buttons. |
| P0 • medium • Reanimated 4.7.1 and Worklets 0.13.0 | The scrubber already coalesces JS work. Schedule rows, the camera and the shader need one consistent instant. | Keep drag displacement and spring on the UI thread, send one committed direction to JS and reuse three cached schedules. No per-frame React updates. Test cancellation, reversals, directional ambiguity and reduced motion. |
| P0 • medium • MapLibre 11.5.2 | The map already uses feature state, a camera mirror, a 96 MiB ambient cache and indexed contour hit testing. | Use the exposed viewport above the current dock to decide whether to recenter. Preserve zoom, respect an active pan and skip travel when the point is visible. Keep the current cache budget. Permanent packs require provider rights and a fetchable style. |
| P0 • medium • react-native-skia 3.14.0 | The solar wash uses a runtime shader, paths have precision guards, and the live entrance intentionally disappears during direct manipulation. | Draw one temporary trimmed stroke on the selected path. Reuse its projection. Keep the complete contour during the effect, drop the extra stroke on completion and suppress it under reduced motion. Preserve polar gaps. |

The SDK references are [Expo Widgets](https://docs.expo.dev/versions/latest/sdk/widgets/), [Apple widget destinations](https://developer.apple.com/documentation/widgetkit/linking-to-specific-app-scenes-from-your-widget-or-live-activity), [MapLibre Camera](https://maplibre.org/maplibre-react-native/docs/components/camera/), [pan gestures](https://docs.swmansion.com/react-native-gesture-handler/docs/gestures/use-pan-gesture/) and [Reanimated timing](https://docs.swmansion.com/react-native-reanimated/docs/animations/withTiming/). Installed types and native renderer registrations were checked against this checkout.

## Other production dependencies

| Rank and cost | Packages | Finding and next useful check |
| --- | --- | --- |
| P1 • high | expo-notifications, expo-background-task, expo-task-manager | The same wake replenishes reminders, widgets and activities. Keep foreground reconciliation and the 60-request iOS budget. Exercise denied background execution, clock rollback and a five-day absence before increasing refresh frequency. |
| P1 • medium | expo-location, expo-haptics, expo-keep-awake, expo-audio | Qibla and Moon share heading logic. Verify focus loss stops sensors, sound and wake locks. Keep haptics at committed transitions. |
| P1 • medium | astronomy-engine, expo-localization | The ephemeris is isolated and the month grid already uses static icons. Compare month-page CPU on older devices before adding a cache. Key any cache by date and display zone. |
| P1 • medium | expo-sqlite, @react-native-async-storage/async-storage | The latter supplies migration and read recovery. Retire only after upgrade testing with pre-migration installs, failed copies and removals. |
| P1 • medium | expo-glass-effect, expo-blur, react-native-safe-area-context | Shared glass has solid and Android blur fallbacks. Measure GPU overdraw with the expanded dock before adding surfaces. Test large type and reduced transparency. |
| P1 • medium | @sentry/react-native, mixpanel-react-native | Keep the existing widget-open event and privacy filters. Inspect release symbolication and verify links cannot expose selected locations. No new analytics fields. |
| P2 • low | expo, react, react-native, react-dom, react-native-screens, @expo/metro-runtime, expo-linking | React Compiler is enabled. Router declares runtime, screens and linking dependencies. Check native and web exports before trimming indirect dependencies. |
| P2 • low | expo-asset, expo-font, expo-symbols, expo-splash-screen, expo-navigation-bar, expo-status-bar, expo-system-ui | Preserve icon fallbacks and splash readiness. Measure cold-start asset cost before adding preload work. |
| P2 • low | expo-application, expo-constants, expo-network, expo-intent-launcher, expo-mail-composer, expo-store-review, expo-web-browser | Platform utilities are narrow integrations. Test unavailable handlers and network changes, keeping local prayer data usable. |
| P2 • medium | expo-build-properties, expo-dev-client, expo-updates | Preserve native compatibility checks, Android API 26 and Vulkan 1.1 requirements. Widget layout and Kotlin changes require new binaries. |

## Performance and release checks

The [earlier measurements](performance-expo58.md) cover different builds. Keep the current 120 FPS preference until identical runs compare it with the platform default and a 60 FPS cap. Measure frame intervals against 16.7 ms at 60 Hz and 8.3 ms at 120 Hz, record p50/p95, missed frames, JS commits, GPU activity and peak RSS. Compare five warm runs per configuration on the same handset with the same map state, temperature and refresh rate. Separate cold start and idle energy runs. Reject a change that trades a repeated visual error or missed input for faster frame times.

Replay the existing map-dock setup and interactions with paired React/native profiling. Also exercise widget cold and warm starts, midnight and DST, calendar and dock swipes, map pan and pinch, timeline scrubbing, resume, large type, screen readers and reduced motion. Confirm a city remains visible after a row tap and a touch interrupts recentering. Compare the same camera and instant before and after the trace has settled.

### Measured timeline cost

Compared Git `4397137c` with this change on Node 26.13.1. Both runs used Stockholm (59.3293, 18.0686), default settings and 17 October 2026 at 10:00 UTC. Six warm-up pairs preceded 30 measured pairs in alternating order. Times below are the upper median per build. Removing only the optional `prayerDate` field produced byte-identical JSON in both comparisons.

| Timeline input | Entries | UTF-8 JSON bytes before → after | Build time before → after |
| --- | ---: | ---: | ---: |
| WidgetKit with solar updates | 91 | 151,703 → 154,043 | 16.85 → 16.78 ms |
| Android without solar updates | 37 | 60,824 → 61,760 | 4.20 → 4.73 ms |

Each nonterminal entry adds 26 bytes. The timing differences are small in absolute terms on a loaded development host. These measurements exclude native serialization, widget host rendering and device energy. No update frequency changed.

### Device verification status

The local Android widget module assembled successfully. The Pixel API 35 baseline stopped at Skia adapter discovery, then the emulator stopped and aborted on boot. The second emulator had a 1.2.0 development client. After forwarding Metro it showed a blank view and never exposed the dock. The fresh APK build and its single-worker retry were terminated during Gradle configuration. Neither replay qualifies as a passing device test. This Linux host had no iOS simulator. Serialized widget layout tests cover links and fallback content, while actual launcher hit targets, directional motion, GPU cost, battery and the frame-rate comparison remain unverified. Keep these checks open before release.

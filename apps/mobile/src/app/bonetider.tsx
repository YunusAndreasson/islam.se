import {
  Camera,
  type CameraRef,
  Map,
  type LngLatBounds,
  type MapRef,
  type PressEvent,
  type ViewStateChangeEvent,
} from '@maplibre/maplibre-react-native';
import { useWeather } from '@/lib/weather/useWeather';
import { WidgetGuide } from '@/components/intro/WidgetGuide';
import { FirstReading } from '@/components/intro/FirstReading';
import { FirstRunButton } from '@/components/intro/FirstRunButton';
import { Dawn } from '@/components/intro/SeasonStory';
import { DEFAULT_COORDS } from '@/lib/settings/types';
import { FirstMapTitle } from '@/components/intro/FirstMapTitle';
import { useNetworkState } from 'expo-network';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AccessibilityInfo,
  AppState,
  Linking,
  type LayoutChangeEvent,
  type NativeSyntheticEvent,
  Platform,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  FadeInUp,
  FadeOut,
  FadeOutUp,
  ReduceMotion,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { CityPreviewStatus } from '@/components/map/CityPreviewStatus';
import { useCityPreview } from '@/components/map/useCityPreview';
import { usePlaceSearch } from '@/lib/location/place-search';
import { placeForLabels } from '@/lib/map/label-place';
import { namedPlace, nearestPlace, placeTitle } from '@/lib/places/nearest';
import { MapLineToast } from '@/components/map/MapLineToast';
import { distanceToLine } from '@/lib/map/line-hit';
import { greatCirclePoints, KAABA, qiblaDistanceKm } from '@/lib/qibla';

import { hapticLight, hapticSelection } from '@/lib/haptics';

import {
  type DayMark,
  DOCK_FLOAT,
  type NextPrayer,
  PrayerDock,
  type PrayerDockHandle,
} from '@/components/map/PrayerDock';
import { MapLessonCard } from '@/components/map/MapLessonCard';
import { Icon } from '@/components/ui/Icon';
import { dockMetrics } from '@/components/map/dock-metrics';
import { LocationLayer } from '@/components/map/LocationLayer';
import { FirstCityLabel, MapMarkersOverlay } from '@/components/map/MapMarkersOverlay';
import { BurialGroundCard } from '@/components/map/BurialGroundCard';
import { BurialGroundLayer } from '@/components/map/BurialGroundLayer';
import { MosqueCard } from '@/components/map/MosqueCard';
import { LocationHint } from '@/components/map/LocationHint';
import { MosqueLayer } from '@/components/map/MosqueLayer';
import { NotificationHint } from '@/components/map/NotificationHint';
import {
  type PrayerArrival,
  type PrayerLineData,
  SolarSkiaOverlay,
} from '@/components/map/skia/SolarSkiaOverlay';
import { usePendingBack } from '@/components/nav/usePendingBack';
import { MapNav } from '@/components/nav/MapNav';
import { useNavMetrics } from '@/components/nav/metrics';
import {
  GlassBackdropProvider,
  GlassBackdropTarget,
  GlassSurface,
} from '@/components/ui/GlassSurface';
import { ANALYTICS_EVENTS, analytics, type PermissionKind } from '@/lib/analytics';
import { useOptionalIntroStatus, useOptionalMapLesson } from '@/lib/intro-context';
import { useLocation } from '@/lib/location/context';
import { getLocationPermissionState } from '@/lib/location/permission';
import {
  noteLocationLaunch,
  noteLocationShown,
  shouldShowLocationHint,
} from '@/lib/location-hint';
import {
  approachEaseMs,
  APPROACH_MIN_STEP,
  approachPose,
  approachWindowEnd,
  paddedCentre,
} from '@/lib/map/approach';
import { openingSwedenCamera, CAMERA_MAX_BOUNDS, CAMERA_MIN_ZOOM } from '@/lib/map/camera-bounds';
import { GLYPH_MIN_ZOOM } from '@/lib/map/dust';
import { cameraTravelMs, cityCameraTarget, cityIsInView, placeCardCameraTarget, TRAVEL_MAX_MS } from '@/lib/map/camera-travel';
import { type Camera as MapCamera, invMercY, mercY, project, unproject } from '@/lib/map/projection';
import { createTroubleBurst, watchResourceFailures } from '@/lib/map/map-diagnostics';
import { ensureBasemapCache } from '@/lib/map/offline';
import { insideLabelBand, visibleLineLabel } from '@/lib/map/visible-line-label';
import { driftedCamera, projectedContour, solarDrift } from '@/lib/map/line-geometry';
import { reportProjectionDrift } from '@/lib/map/projection-guard';
import { idleSolarInterval, solarRenderInstant } from '@/lib/map/solar-render-clock';
import { exposeMapDevHooks } from '@/lib/map/dev-hooks';
import { burialGroundForPress, type BurialGround } from '@/lib/burial-grounds';
import { getMosques, mosqueForPress, type Mosque } from '@/lib/mosques';
import { basemapGroundFor, firstRunMapStyleJsonFor, nordicMapStyleJsonFor } from '@/lib/map/nordicStyle';
import {
  noteNotificationLaunch,
  noteNotificationShown,
  remindersOfferable,
  shouldShowNotificationHint,
} from '@/lib/notification-hint';
import { getNotificationPermissionState, NOTIFY_PRAYERS } from '@/lib/notifications';
import { lonLatOf, type LonLat } from '@/lib/coordinates';
import {
  computePrayerTimes,
  formatTime,
  PRAYER_LABELS,
  PRAYER_ORDER,
  PRAYER_SWEDISH_NAMES,
  selectNextPrayer,
} from '@/lib/prayer-times';
import { computeSignature } from '@/lib/settings/compute-signature';
import { useSettings } from '@/lib/settings/context';
import type { LocationMode, NamedLocation } from '@/lib/settings/types';
import { buildLines } from '@/lib/solar/field';
import { fajrExample, seasonalGrid, demoDayStart, demoFrame, demoMoment, MAP_LESSON_EXAMPLES } from '@/lib/solar/demo-year';
import { gridForDay } from '@/lib/solar/grid-cache';
import { polarBoundaryFor } from '@/lib/solar/sun';
import { LIVE_TICK_MS, useSolarClock } from '@/lib/solar/useSolarClock';
import { addZoneDays, startOfZoneDay, zoneDayLength, zonePrayerDate } from '@/lib/zone-time';
import { activeFajrEnd, cityComparison } from '@/lib/prayer-summary';
import { adjacentPrayer, type PrayerSelection } from '@/lib/prayer-preview';
import { PRAYER_COUNTDOWN_URL } from '@/widget/links';
import { motion, radius, space, type } from '@/theme/tokens';
import { skyChromeAt } from '@/lib/solar/sky-chrome';
import { SkyChromeProvider } from '@/theme/skyChrome';
import { useActiveScheme, useColors } from '@/theme/useColors';

// Sweden bounding box, flat [west, south, east, north] (MapLibre GL JS style).
// Tightened 2026-05-29 so the initial framing zooms in a notch — the previous
// box was generous around every edge (Norway/Denmark/Finland sea on three sides),
// which made the country read smaller than it had to. Bounds are still chosen so
// that with the bottom dock-padding (DOCK_MARGIN), Malmö's south coast lands
// CLEARLY above the dock — never tucked under it.
//   • WEST  11.15 — at Strömstad (11.17°), Göteborg (11.97°) safe inside
//   • SOUTH 55.35 — just at Smygehuk (55.34°), Malmö (55.61°) sits above the dock
//   • EAST  23.7 — past Stockholm's archipelago + Haparanda's main coast
//   • NORTH 69.00 — a hair below Treriksröset (69.06°), invisible at country zoom
const WEST = 11.15;
const SOUTH = 55.35;
const EAST = 23.7;
const NORTH = 69.0;
const SWEDEN_BOUNDS: LngLatBounds = [WEST, SOUTH, EAST, NORTH];
// Street scale, where "Visa min position" lands for a reader outside Sweden: their own
// block, with the qibla ray leaving the dot.
const LOCATE_ZOOM = 11;

// The furthest the camera may wander, and the floor it may zoom out to, both live in
// lib/map/camera-bounds — because the prayer-time lattice has to cover exactly this box
// (see DEFAULT_GRID_BOUNDS in solar/field), and when the two were written out separately
// the lattice was the smaller of them and every line ended in mid-sea.
const MAX_BOUNDS = CAMERA_MAX_BOUNDS;
const MIN_ZOOM = CAMERA_MIN_ZOOM;

/** Frame the city and the nearest sampled point on its contour. A remote/polar line
 * must never pull the camera away from the selected town. */
function readingBounds([lon, lat]: LonLat, lines: PrayerLineData['polylines'] = []): LngLatBounds {
  let nearestLon = lon;
  let nearestLat = lat;
  const longitudeScale = Math.cos(lat * Math.PI / 180);
  let nearestDistance = 1;
  for (const line of lines) {
    for (const [x, y] of line) {
      const distance = ((x - lon) * longitudeScale) ** 2 + (y - lat) ** 2;
      if (distance >= nearestDistance) continue;
      nearestDistance = distance;
      nearestLon = x;
      nearestLat = y;
    }
  }
  return [Math.min(lon, nearestLon) - 0.27, Math.min(lat, nearestLat) - 0.10,
    Math.max(lon, nearestLon) + 0.27, Math.max(lat, nearestLat) + 0.10];
}

const NO_MOSQUE_POINTS: readonly LonLat[] = [];

// Keep Reanimated's intentionally imperative shared-value writes behind small module helpers.
// React Compiler can then optimize the screen around those imperative UI-thread bridges
// without treating the whole component as a mutation hazard.
function publishSharedCamera(camera: SharedValue<MapCamera>, next: MapCamera): void {
  camera.set(next);
}

function resizeSharedCamera(
  camera: SharedValue<MapCamera>,
  width: number,
  height: number,
): void {
  camera.set({ ...camera.get(), width, height });
}

// The lat/lon at the geometric centre of the visible viewport, derived from the
// reported bounds. We use this — NOT `event.nativeEvent.center` — because in
// maplibre-react-native v11 (aligned with MapLibre GL JS) `center` is the camera's
// TARGET, which is shifted by any active Camera padding (e.g. our initial fitBounds
// reserves space at the bottom for the dock, so the reported `center` is ~135 px
// north of the actual viewport centre). Our Skia + RN-marker projections both anchor
// cam.lat/cam.lon at (width/2, height/2) — using the padded centre put every city
// ~50 svenska mil south of where the basemap actually rendered it (the user's
// report). Bounds are unpadded and unambiguous.
function viewportCentreFromBounds(
  west: number, south: number, east: number, north: number,
): { lon: number; lat: number } {
  return {
    lon: (west + east) / 2,
    lat: invMercY((mercY(north) + mercY(south)) / 2),
  };
}

/** A settled camera pose, in the unpadded viewport-centre convention above. */
interface Frame {
  lon: number;
  lat: number;
  zoom: number;
}

// How far two settled poses may differ and still be the same view for the reader's
// purposes: ~0.5° lat/lon (~50 km) or 0.05 zoom — enough to ignore floating-point drift
// and MapLibre's own constraint nudges, small enough that any real pan or pinch exceeds them.
const FRAME_ZOOM_TOLERANCE = 0.05;
const FRAME_DEGREE_TOLERANCE = 0.5;

/** How far apart two poses are, in units of the tolerances above: 1 is the edge of "the
 *  same view", and the three axes weigh exactly as they do in that test. */
function frameDistance(a: Frame, b: Frame): number {
  return Math.max(
    Math.abs(a.zoom - b.zoom) / FRAME_ZOOM_TOLERANCE,
    Math.abs(a.lat - b.lat) / FRAME_DEGREE_TOLERANCE,
    Math.abs(a.lon - b.lon) / FRAME_DEGREE_TOLERANCE,
  );
}

/** Whether two settled poses are the same view for the reader's purposes. */
function sameFrame(a: Frame, b: Frame | undefined): boolean {
  return b !== undefined && frameDistance(a, b) <= 1;
}
// Extra breathing room (dp) reserved above the dock, so the south coast sits
// clearly above it rather than pressed against its top edge. Only needs to clear
// the tile-rendered Malmö label now — 16dp is the floor that still leaves the
// halo readable above the dock's top edge.
const DOCK_MARGIN = space.lg;

// MapLessonCard is a taller surface than the collapsed dock it replaces (a caption, a
// fact sentence and a dot row, against the dock's one countdown line and a scrubber) —
// measured at roughly 360dp against the dock's ~140dp while it still carried the colour
// legend (removed 2026-09-19), so 360 is now an upper bound. Only floating cards read it,
// and a card sitting a little high over the lesson costs nothing. Used for
// clearing floating UI elements (MosqueCard) above whichever surface is showing — NOT
// for the camera's own framing (see the note at SWEDEN_BOUNDS's initialViewState): an
// earlier version fed this into the initial fitBounds' bottom padding too, on the theory
// that it would keep Malmö clear of the card the same way it keeps MosqueCard clear of
// it. It did, but fitBounds ties padding to zoom — reserving 360dp instead of the dock's
// ~140dp forced the WHOLE view to zoom out to keep the bounds fully visible above it,
// which pulled Norway/Denmark/the Baltic into frame right when a tight Sweden was the
// point (the map lesson is explaining the country's own prayer lines). Letting the card
// sit over a bit of the south coast instead of forcing that zoom-out was the trade the
// product call landed on.
const LESSON_CARD_HEIGHT = 360;

// How long the reveal cover waits for the map before giving up on it — see `mapPainted`.
// Long, on purpose: what it is covering is not a wait, it is the map's land without its
// detail, so overshooting costs nothing and undershooting brings the flash back.
const MAP_REVEAL_TIMEOUT_MS = 8000;
// The dissolve itself. Slower than `motion.base`, because this is one continuous surface
// gaining detail rather than an element arriving — at 240 ms the tiles read as popping in.
const MAP_REVEAL_MS = 520;

// How close (ms) the next prayer must be before its line starts breathing — the
// "prayer is about to begin" signal. Ten minutes: matches the common adhan-reminder
// horizon, long enough to be noticed, short enough that the breath stays special.
const IMMINENT_WINDOW_MS = 10 * 60_000;

// REMOVED 2026-08-10 — the daybreak intro. On every cold launch the map used to jump the
// displayed instant to Stockholm midnight and sweep it back to now over ~3.8 s, replaying
// the day's prayer lines and dragging the dock's slider thumb along with it. The user
// asked for it gone: opening the app should show the present moment, not travel to it.
// The screen now paints straight at `clock.now` and the live glide owns nowFraction from
// the first frame. If it is ever wanted back, `git show 0194863 -- src/app/bonetider.tsx`
// has the whole machine (sweep timing, per-step contour replay, tap-to-skip, and the
// `introActive` drift-clamp lift in SolarSkiaOverlay/PrayerDock that went with it).

// The launch's soft ask arrives one beat after the map settles: long enough that it lands on
// a still screen, as the next thing rather than alongside the first paint. There used to be
// two more beats in front of it — the dock opening on its own to show the day's times,
// holding 2.5 s, and shutting — and when the dock stopped opening at launch (it now opens
// once, after the map lesson) those beats stayed behind as 3.2 s of waiting in front of an
// empty screen.
const HINT_DELAY_MS = 1000;
/** The Återställ chip's own height, near enough — paddingVertical 8 twice, a 1.5 ring twice
 *  and an 18 dp line. Everything that has to stack under the chip counts in these. */
const CHIP_HEIGHT = 34;
// The hint clears the MapNav instrument row AND the Återställ chip's lane under it. The
// numbers come from MapNav rather than being written again here: this was once a
// hand-copy of "one 46 dp disc at insets.top + 10", and the day a second disc joined the
// first it would have been silently wrong, with the hint card landing on top of the Moon.
// It reads the lane at render time (not as a module constant) because the discs grow with
// the reader's text size — a fixed copy would put the hint back over them at 1.5×.
const hintTopOffset = (laneTop: number): number => laneTop + CHIP_HEIGHT + space.md;
// The basemap-failure notice shares the Återställ chip's centred lane, so it is pushed
// one chip-height + gap below it: both states can be true at once (a failed style does
// not stop the user panning), and stacked is the only arrangement where neither hides
// the other.
const MAP_ERROR_OFFSET = CHIP_HEIGHT + space.sm;

/** The offer queue's decision, as one async function so the gate effect below reads as a
 *  sequence rather than a nest of conditionals. Returns null when this launch has nothing
 *  worth asking, otherwise the card and which of its two showings this is.
 *
 *  Both branches ask the same three questions in the same order: is the feature still
 *  worth offering, would the card's button do anything, and does this hint's own frequency
 *  policy allow another showing? For location that means 'undetermined' ONLY — a granted
 *  user needs no card, and a hard-denied one can no longer be prompted (iOS spends its
 *  single dialog once), so offering a button that would silently do nothing is worse than
 *  staying quiet; both keep to Inställningar, which has the system-settings door. For
 *  reminders the card is about the SETTING, which ships off, so it is also offered on an
 *  Android phone that granted notifications without asking: see remindersOfferable. */
async function pickOffer(
  locationMode: LocationMode,
  notificationsEnabled: boolean,
): Promise<{ permission: PermissionKind; showing: number } | null> {
  // Location first — see the gate. Skipped entirely in manual mode: the user has already
  // named their city, and asking for GPS on top of that second-guesses them.
  if (locationMode === 'gps' && (await getLocationPermissionState()) === 'undetermined') {
    const record = await noteLocationLaunch();
    if (shouldShowLocationHint(record)) return { permission: 'location', showing: record.shown + 1 };
  }
  // Reminders already on — there is nothing to offer, so nothing to introduce.
  if (!notificationsEnabled && remindersOfferable(await getNotificationPermissionState(), Platform.OS)) {
    const record = await noteNotificationLaunch();
    if (shouldShowNotificationHint(record)) {
      return { permission: 'notifications', showing: record.shown + 1 };
    }
  }
  return null;
}

export default function Bonetider() {
  const router = useRouter();
  const { calendar, shortcut: widgetTarget } = useLocalSearchParams<{ calendar?: string; shortcut?: string }>();
  const scheme = useActiveScheme();
  const colors = useColors();
  const cameraRef = useRef<CameraRef>(null);
  const mapRef = useRef<MapRef>(null);
  const [mapStyleRevision, setMapStyleRevision] = useState(0);
  const [dockExpanded, setDockExpanded] = useState(false);
  const prayerDockRef = useRef<PrayerDockHandle>(null);
  // The initial framing — captured from the first settled region event after the
  // fitBounds-on-mount. Used as the comparison anchor for "has the user moved the
  // map?" (so the Reset chip appears when they have) and as the target the Reset
  // button restores. The user is otherwise free to pan/zoom anywhere they like.
  const initialFrame = useRef<Frame | undefined>(undefined);
  // Set while a reset's fitBounds is in flight, so the settled event that ends it
  // re-anchors `initialFrame` instead of being measured against it. See the comment
  // at the check in onRegionDidChange.
  const resetPending = useRef(false);
  // THE LEAN — the map zooms gently toward the reader as a prayer approaches and back out
  // after it (lib/map/approach; `reconcileLean` below decides when it may move). Home stays
  // `initialFrame`, the whole-Sweden fit; `restFrame` is the pose the app is actually
  // holding, home plus the current lean, and it is what "has the reader moved the map?" is
  // measured against. Keeping the two apart is the whole trick: were the leaned pose ever
  // adopted as home, the next tick would lean in on top of it, and the map would ratchet
  // inward all the way to the prayer.
  const restFrame = useRef<Frame | undefined>(undefined);
  // The zoom delta the camera was last sent, so a tick that changes nothing sends nothing.
  // Also what tells the lean's own landing from a re-fit of home in onRegionDidChange:
  // while it is non-zero the app is holding a leaned pose, and a settle it did not cause
  // is whichever of the two it lands nearer.
  const appliedLean = useRef(0);
  // After Återställ ("visa hela Sverige") during a lean: the reader asked for the whole
  // country, so the map stays whole until this prayer's window has run out.
  const leanSuspendedUntil = useRef(0);
  // Bumped when a settle re-anchors home, so the lean is recomputed against the new home.
  // State, not a direct call: the lean runs in an effect, and an effect event may only be
  // called from effects.
  const [homeEpoch, setHomeEpoch] = useState(0);
  // True from the first camera-move event until the camera comes to rest — a pan, a fling,
  // a pinch or one of our own fitBounds animations. The solar clock reads it to keep a
  // 30 s tick from landing mid-gesture: a tick rebuilds the whole-country field and
  // re-renders this screen on the JS thread, which is the same thread that must forward the
  // next camera frame to the Skia overlay, so the overlay stalls against the basemap for as
  // long as the rebuild takes. A ref, not state, so the gesture itself causes no render;
  // see useSolarClock's `shouldDefer` for the bound that keeps this from ever sticking.
  const mapMoving = useRef(false);
  const settledZoom = useRef(0);
  const [idleInterval, setIdleInterval] = useState(0);
  const tapSequence = useRef(0);
  const pendingCard = useRef<{ place: Mosque | BurialGround; sequence: number } | null>(null);
  const movingAtTouchStart = useRef(false);
  const isMapMoving = useCallback(() => mapMoving.current, []);

  const insets = useSafeAreaInsets();
  // The nav discs grow with the reader's text size, so the lane under them does too —
  // every floating card in the top region (the Återställ chip, the basemap notice, the
  // permission hints) measures from this rather than from a baked-in 46 dp disc.
  const { laneTop: navLaneTop } = useNavMetrics();
  const { width: screenW, height: screenH, fontScale } = useWindowDimensions();
  // Space the floating dock occupies from the screen bottom = card height + the
  // safe-area inset + the float gap beneath it. The map reserves this much so
  // southern Sweden (Malmö) is never hidden behind the dock.
  const dockTravel = useSharedValue(0);
  const collapsedDock = dockMetrics(fontScale).collapsed + insets.bottom + DOCK_FLOAT;
  // The camera's bottom padding for the Sweden framing — one value for the initial fit, the
  // reset and the lean, so the three can never frame against different docks. Always the
  // dock's (shorter) clearance, never dockSlotBottom — see the note at LESSON_CARD_HEIGHT
  // for why reserving the taller card's height here would zoom the whole view out instead
  // of just framing Sweden more tightly.
  const fitPadding = useMemo(
    () => ({ top: 0, right: 0, bottom: collapsedDock + DOCK_MARGIN, left: 0 }),
    [collapsedDock],
  );

  const { settings, loaded: settingsLoaded, settingsReady, update } = useSettings();
  const { coords, label: placeLabel, source, place, locationIsCached } = useLocation();
  // Keep the normal Sweden framing, but allow the position control to reach travellers.
  const cameraBounds = useMemo<LngLatBounds>(() => [
    Math.max(-180, Math.min(MAX_BOUNDS[0], coords.longitude - 2)),
    Math.max(-85, Math.min(MAX_BOUNDS[1], coords.latitude - 2)),
    Math.min(180, Math.max(MAX_BOUNDS[2], coords.longitude + 2)),
    Math.min(85, Math.max(MAX_BOUNDS[3], coords.latitude + 2)),
  ], [coords.longitude, coords.latitude]);
  // The mosque whose detail card is open (tapped on the mosque POI layer), or null.
  const [selectedMosque, setSelectedMosque] = useState<Mosque | null>(null);
  // The burial ground whose card is open, or null. The two cards share one slot above the
  // dock, so choosing either kind of place closes the other's card.
  const [selectedBurialGround, setSelectedBurialGround] = useState<BurialGround | null>(null);
  // Hiding a layer dismisses its selection. Re-enabling it starts with all pins unselected.
  if (!settings.showMosques && selectedMosque) setSelectedMosque(null);
  if (!settings.showBurialGrounds && selectedBurialGround) setSelectedBurialGround(null);
  const locationIsFallback = source === 'default';
  // Pause the clock's live tick while another route is on top, so the map's field
  // isn't rebuilt in the background (e.g. every 30 s while the user is on Inställningar).
  const isFocused = useIsFocused();
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setAppActive(state === 'active'));
    return () => subscription.remove();
  }, []);
  const mapActive = isFocused && appActive;
  const clock = useSolarClock(mapActive, isMapMoving);
  // Stable across renders (useSolarClock memoises it with no deps), unlike `clock` itself —
  // so the settled-camera handler below can depend on it without being rebuilt on every
  // tick and every scrub frame.
  const flushClock = clock.flush;
  // 'done' when there is no provider (the screen tests mount this on its own), so the
  // soft-ask queue behaves exactly as it did before the introduction existed.
  const introStatus = useOptionalIntroStatus();
  const { pending: mapLessonPending, initialStep, replaying, dismiss: dismissMapLesson } = useOptionalMapLesson();
  const [finishedReading, setFinishedReading] = useState(false);
  const [keepReading, setKeepReading] = useState(introStatus === 'pending');
  const [widgetOpenedAt, setWidgetOpenedAt] = useState<number | null>(null);
  const [firstRunModalOpen, setFirstRunModalOpen] = useState(false);
  // Native modals cover the map without changing route focus. Keep prayer
  // deadlines live, but suspend the drawing clock and instruments underneath.
  const mapVisible = mapActive && widgetOpenedAt === null && !firstRunModalOpen;
  const [openedSchedule, setOpenedSchedule] = useState(false);
  const [titleBottom, setTitleBottom] = useState(0);
  const [readingHeight, setReadingHeight] = useState(0);
  const [mapTakenOver, setMapTakenOver] = useState(false);
  const [month, setMonth] = useState<5 | 11>(5);
  const [storyClosed, setStoryClosed] = useState(false);
  const [wasReplaying, setWasReplaying] = useState(replaying);
  if (wasReplaying !== replaying) {
    setWasReplaying(replaying);
    if (replaying) {
      setStoryClosed(false);
      setMonth(5);
      setOpenedSchedule(false);
      setFinishedReading(false);
      setMapTakenOver(false);
    }
  }
  if (introStatus === 'pending' && !keepReading && !finishedReading) setKeepReading(true);
  const firstRun = !finishedReading && (introStatus === 'pending' || keepReading);
  const seasonal = firstRun && !storyClosed && !openedSchedule && initialStep === 0;
  const opening = seasonal || (firstRun && !openedSchedule && source === 'default');
  const headerBottom = Math.max(insets.top + navLaneTop, opening ? titleBottom + space.sm : 0);
  const introMeasured = (!opening || titleBottom > 0) && (!firstRun || readingHeight > 0);

  // How much bottom clearance a floating UI element (MosqueCard) needs to sit above
  // whichever of the two mutually-exclusive bottom surfaces is actually showing —
  // MapLessonCard is roughly 360dp against the dock's ~140dp (see LESSON_CARD_HEIGHT).
  // mapLessonPending is already settled by the time Bonetider first mounts
  // (valkommen.tsx's finish() arms it before navigating), so there is no race to
  // resolve here. NOT used for the camera's own fitBounds padding — see the comment
  // at SWEDEN_BOUNDS's initialViewState below for why that stays fixed to the dock's
  // (shorter) height regardless of which surface is up.
  const dockSlotBottom = mapLessonPending
    ? LESSON_CARD_HEIGHT + insets.bottom + DOCK_FLOAT
    : collapsedDock;

  // The map lesson's own stepping state — independent of `clock`, `grid` and `solar`
  // below, which stay wired to the live day throughout. `today` is captured once, in a
  // lazy initialiser: it only decides which year the examples are sampled from, and
  // re-reading the clock would rebuild a frame at midnight for no gain (same trick the
  // old standalone demo used).
  //
  // Deliberately no autoplay: an earlier version played through the examples on a timer
  // before handing over to manual stepping, but that meant the first thing the lesson did
  // was something the user didn't do — the chevrons are the only way this advances now, so
  // every example the user sees is one they asked to see.
  const [lessonIndex, setLessonIndex] = useState(0);
  const [lessonToday] = useState(() => Date.now());

  // The map camera, mirrored from MapLibre's region events. BOTH overlays — the Skia
  // field canvas and the RN marker/pill layer — now read the `cam` shared value and
  // project on the UI thread, so a live pan moves them without a React render. React only
  // owns the rendered viewport size; camera pose stays in `cam`, including after a settled
  // region event. Keeping settled lon/lat/zoom in state used to re-render this entire screen
  // even though no React component consumed those values.
  // Camera state is seeded with the window dims so the first paint isn't blank, and the
  // Map's onLayout below replaces width/height with the actual rendered viewport so the
  // Skia overlay's projection matches the basemap (on iOS the Stack screen content area
  // can be smaller than the window — see the onLayout for why this matters).
  const cam = useSharedValue<MapCamera>({ lon: 17.4, lat: 62.1, zoom: 4, width: screenW, height: screenH });
  // Android: coming back from another screen, MapLibre's SurfaceView can stay black until
  // the camera moves (seen on the emulator). A zoom out-and-back too small to see redraws it
  // without giving up the SurfaceView (see the <Map> note). Skipped while the map is
  // already moving, so a returning search flight is never cut short.
  const leftMap = useRef(false);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    if (!isFocused) { leftMap.current = true; return; }
    if (!leftMap.current) return;
    let back: ReturnType<typeof setTimeout>;
    const out = setTimeout(() => {
      if (mapMoving.current) return;
      const { zoom } = cam.get();
      cameraRef.current?.zoomTo(zoom + 0.001, { duration: 0 });
      back = setTimeout(() => cameraRef.current?.zoomTo(zoom, { duration: 0 }), 100);
    }, 800);
    return () => { clearTimeout(out); clearTimeout(back); };
  }, [isFocused, cam]);
  const [viewportSize, setViewportSize] = useState({ width: screenW, height: screenH });
  // Gate the overlay (Skia field + RN markers) until the FIRST settled region event
  // lands — projecting against the seed camera (lat=62.1, zoom=4) puts every city far
  // off where the basemap actually rendered after fitBounds. By waiting for the first
  // settled event, the overlay never paints against a stale camera.
  const [cameraReady, setCameraReady] = useState(false);
  const reduceMotion = useReducedMotion();
  const [reduceCityMotion, setReduceCityMotion] = useState(reduceMotion);
  useEffect(() => {
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceCityMotion);
    return () => subscription.remove();
  }, []);

  // The basemap is fetched over the network at runtime (vector tiles + glyphs from
  // OpenFreeMap/MapTiler, elevation from the DEM host), so it can simply fail — offline,
  // captive portal, provider outage, expired key. Until now that failure was completely
  // silent: MapLibre renders nothing, the Skia wash and the prayer lines carry on
  // painting perfectly over the void, and the screen reads as "the map is broken" with
  // no way to tell whether it's the app or the network.
  //
  // TWO shapes of failure, and they need different words:
  //   • 'style'   — onDidFailLoadingMap. Rare here by construction: the style is inline JSON
  //                 (lib/map/nordicStyle), so there is no style document to fetch and fail.
  //   • 'network' — the ordinary one, and the one that used to be invisible. The style loads
  //                 fine and every tile, glyph and TileJSON behind it fails, which fires no
  //                 map event whatsoever. MapLibre's native log stream is the only channel
  //                 that sees it; see lib/map/map-diagnostics.
  //
  // The overlay is deliberately NOT gated on this. Its geometry comes from the solar
  // engine, not from tiles — the prayer lines are still true without a basemap under
  // them, and hiding them would turn a degraded map into a dead screen. We say what
  // happened instead, and let the rest keep working.
  const [mapTrouble, setMapTrouble] = useState<'style' | 'network' | null>(null);
  // Counts resource failures in a sliding window, so one transient 500 on a working
  // connection cannot flash a notice, and so a "finished rendering fully" event is only
  // believed as recovery once the failures have actually stopped.
  const troubleBurst = useMemo(() => createTroubleBurst(), []);
  useEffect(() => {
    return watchResourceFailures((at) => {
      if (troubleBurst.hit(at)) {
        // 'network' outranks a style failure in the copy: with an inline style, a style
        // error is a bug in our own JSON, while this is the one the reader can act on.
        setMapTrouble('network');
      }
    });
  }, [troubleBurst]);

  // THE REVEAL. MapLibre paints its own surface a pale grey until the first tiles
  // composite — on a dark screen that is a bright flash between the introduction and the
  // map, and there is no prop for it (v11's Map takes no background/load colour, and
  // androidView="texture" was tried and makes no difference: the fill is the renderer's,
  // not the surface's). So the screen paints the basemap's OWN land colour over the map
  // and dissolves it once the map has really drawn — see the cover below `Map`.
  //
  // Latched, never un-set: this is the first paint of the session, not a state the map
  // returns to. onDidFinishRenderingMapFully fires again on every settled render
  // afterwards, and a cover that could come back would blink over the map on every pan.
  const [mapPainted, setMapPainted] = useState(false);
  const revealMap = useCallback(() => setMapPainted(true), []);
  // Whether the basemap is currently rendered COMPLETELY — see noteFullRender for why this
  // is not the same question as `mapPainted`.
  //
  // ⚠️ NOT A ONE-WAY LATCH, and it was one for a moment. Set true and left there, the offline
  // notice can only ever appear before the first complete render — so a reader who opens the
  // app online, then goes offline on a train and pans somewhere with no cached tiles, gets
  // blank land and silence: the same hole this notice exists to close, moved from "cold
  // launch" to "any time after the first good render". It is cleared again whenever the map
  // MOVES while offline, which is exactly when tiles it does not hold can come into view;
  // a settled full render then sets it back and the notice withdraws on its own.
  const [mapComplete, setMapComplete] = useState(false);
  // Every tile in view has arrived and composited. That is the honest recovery signal for a
  // network failure — but only once the failures have stopped: the renderer can report a
  // finished frame while requests are still erroring, and clearing on that would blink the
  // notice off in front of a map that is still empty.
  const noteFullRender = useCallback(() => {
    revealMap();
    // A SEPARATE latch from `mapPainted`, and the difference is the whole point of it.
    // `mapPainted` is also set by the safety-net timeout below — "stop waiting and show
    // what we have", which offline means empty land. This one is only ever set by the map
    // telling us every tile in view actually arrived, which is the only evidence that the
    // basemap is genuinely there. The offline notice reads THIS: conflating the two would
    // have cleared the notice eight seconds into an outage, precisely when the reader is
    // looking at a blank map and most needs to be told why.
    setMapComplete(true);
    setMapTrouble((prev) => {
      if (prev !== 'network' || !troubleBurst.quiet(performance.now())) return prev;
      // Hand the counter a clean slate along with the notice, or the next outage would be
      // counting from failures this one already spent.
      troubleBurst.clear();
      return null;
    });
  }, [revealMap, troubleBurst]);
  // The safety net. `…MapFully` means every tile in view arrived, so a phone on a bad
  // train connection could wait on it far longer than anyone should look at a flat
  // ground — and offline it never fires at all. After this the cover goes regardless:
  // the worst case is the flash we started with, which is a better failure than a map
  // that never appears. Deliberately generous, because the cover is not a spinner — it
  // is the map's own land colour, so a reader waiting behind it is looking at Sweden
  // without its detail rather than at a loading screen.
  useEffect(() => {
    const timer = setTimeout(revealMap, MAP_REVEAL_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [revealMap]);

  // ⚠️ THE HOLE THE LOG WATCHER CANNOT SEE, closed here.
  //
  // lib/map/map-diagnostics says it outright, from a measured device session: offline on
  // Android, MapLibre DEFERS its requests rather than failing them, so not one line is
  // logged and `mapTrouble` never fires. The reader opening the app in a mosque basement —
  // the exact situation the offline story exists for — got flat land, correct prayer lines
  // floating on it, and no word about which half was broken.
  //
  // A connectivity read is the only channel that sees that, and it is used for two things
  // and nothing more:
  //
  //   • the WORDS. "Kartan svarar inte" and "du är offline" are different problems with
  //     different remedies, and the app knows which one it has.
  //   • the one case the watcher misses: offline with a basemap that never completed. Once
  //     it HAS completed, being offline is not news — the ambient cache means a returning
  //     reader gets their whole map with no network at all, and a notice over a perfectly
  //     good map would be the app complaining about nothing.
  const { isInternetReachable } = useNetworkState();
  const offline = isInternetReachable === false;

  const trouble: 'style' | 'network' | 'offline' | null =
    offline && (mapTrouble != null || !mapComplete) ? 'offline' : mapTrouble;

  // ⚠️ THE BASEMAP DRAWS FIRST, THEN SKIA STARTS. Until this latch is set, nothing on this
  // screen mounts a Skia canvas: the wash and the prayer lines (with their pills, which label
  // them) wait, and the Moon disc in the nav draws with native views.
  //
  // THE BUG THIS FIXES (Sentry ISLAM-SE-J and ISLAM-SE-K, 1.3.3, iPhone SE 2nd gen): the app
  // froze two to four seconds into launch until the reader or the watchdog killed it. MapLibre
  // on iOS renders on the MAIN thread and compiles each shader the first time a layer draws
  // (`-[MTKView draw]` → `newLibraryWithSource:` in the report), and a compile goes through
  // the process's one Metal compiler connection. Skia starts its GPU device the moment its
  // first canvas gets a window, and the device starts a pipeline warmup at once
  // (RNSkPipelineWarmup, a built-in set of pipelines on a launch without a record), next to
  // the canvases' own first pipelines and Dawn's async ones. The same report has four Skia
  // threads inside that connection, and the main thread queued behind them. On an A13 with
  // 80 MB free that queue was longer than anyone waited.
  //
  // The cure is order, not speed: let MapLibre finish the compiles the first full view needs
  // (`mapPainted`: the first complete render, a failed style, or the cover's safety net),
  // then start Skia. Map trouble opens it too — offline or with failing tiles MapLibre has
  // little left to compile, and the lines are then the part of the screen still telling the
  // truth (see `mapTrouble`). Latched: the next pan's offline blip must not unmount the
  // overlay. Android takes the same order so that the launch is one sequence on both
  // platforms; no Android report is known to need it.
  const [gpuReady, setGpuReady] = useState(false);
  if (!gpuReady && (mapPainted || trouble != null)) setGpuReady(true);

  // Let MapLibre keep the basemap it has already fetched instead of re-fetching it every
  // launch (see lib/map/offline for why this is a cache cap and not an offline download).
  // Fire-and-forget on mount: it is an optimisation, and a phone that refuses it still gets a
  // map. Runs once — the value it sets is stored in MapLibre's own database, not in state.
  useEffect(() => {
    void ensureBasemapCache();
  }, []);
  // Measured, not assumed: the notice's copy wraps to a second line on a narrow screen or
  // at a large font scale, so its height is the only honest way to place anything beneath
  // it. Feeds `hintTop` below — see there for what was colliding.
  const [noticeHeight, setNoticeHeight] = useState(0);

  // Flips true as soon as the user has noticeably panned or zoomed away from the
  // initial framing. Switches the position button to a reset action.
  const [moved, setMoved] = useState(false);
  const [lineMessage, setLineMessage] = useState<{ text: string; id: number } | null>(null);
  const dismissLineMessage = useCallback(() => setLineMessage(null), []);
  const [introduceDock, setIntroduceDock] = useState(false);

  // Where the top region's two full-width callouts sit. HINT_TOP_OFFSET only ever cleared
  // the nav discs and the Återställ chip's row; it never accounted for the basemap-failure
  // notice, which shares the SAME left/right band and starts 10dp ABOVE it — and, being
  // rendered last, drew straight over the hint card's icon and title. The two are fully
  // independent (styleFailed comes from onDidFailLoadingMap; the offer queue only waits on
  // cameraReady), so the collision is not a corner case: it is what a first launch on a
  // weak connection looks like, which is exactly when both have something to say.
  const noticeTop = insets.top + (opening ? Math.max(130, navLaneTop) : navLaneTop) + MAP_ERROR_OFFSET;
  const hintTop = Math.max(
    insets.top + hintTopOffset(navLaneTop),
    trouble != null && noticeHeight > 0 ? noticeTop + noticeHeight + space.sm : 0,
  );

  // Bumped on every camera publish. The projection guard samples it before asking MapLibre
  // where a coordinate is, and compares afterwards: anything published in between means the
  // map moved during the round-trip, so the answer describes a different camera than the one
  // being checked. A ref, because this must not cause a render of its own.
  const publishSeq = useRef(0);

  const publishCamera = useCallback(
    (next: MapCamera) => {
      // Both overlays project from this shared value, so publishing camera pose never
      // needs a React state update.
      publishSharedCamera(cam, next);
      publishSeq.current += 1;
    },
    [cam],
  );

  useEffect(() => {
    // Preserve the latest camera pose while updating only the dimensions React owns.
    resizeSharedCamera(cam, viewportSize.width, viewportSize.height);
  }, [viewportSize, cam]);

  // Development only: lets a profiling or screenshot session set the instant and the camera
  // exactly (see lib/map/dev-hooks). Every handle is one the screen already uses.
  const { goToDay, setInstant, setFraction: scrubTo, reset: goLive } = clock;
  useEffect(
    () =>
      exposeMapDevHooks({
        goToDay,
        showInstant: setInstant,
        setFraction: scrubTo,
        live: goLive,
        jumpTo: (lon, lat, zoom) =>
          cameraRef.current?.jumpTo({
            center: [lon, lat],
            zoom,
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
          }),
        camera: () => cam.get(),
      }),
    [goToDay, setInstant, scrubTo, goLive, cam],
  );

  // The displayed instant as a fraction of the Stockholm day, on the UI thread, so the
  // wash shader redraws as the day is scrubbed without a React render or basemap re-tile.
  //
  // The wash and prayer lines share wall time. At rest the clock can sleep
  // between visible changes. Scrubbing pins it to the finger instead.
  const nowFraction = useSharedValue(clock.fraction);

  // The launch's soft ask: the ONE question this launch has earned the right to ask, or
  // none — a daily user whose answers are in sees nothing at all on a cold launch.
  //
  // 'idle' → 'hint-location' | 'hint-notifications' (the offer) → 'done'. The gate below
  // may be torn down freely by an unrelated change (opening a mosque card flips armOffer)
  // until it commits; once it has, the card is up and retires itself.
  const [phase, setPhase] = useState<'idle' | 'hint-location' | 'hint-notifications' | 'done'>('idle');
  // Once played (or the card dismissed/answered) the sequence must not restart this
  // session, even though the gate conditions below all go on being true.
  const introOfferDone = useRef(false);
  // The offer belongs to the app's opening moment, not to time travel. Gating on the
  // viewed day means a user who steps to next Friday never gets an unprompted card there
  // — and, because the gate effect's cleanup runs before the HINT_DELAY_MS timer fires,
  // stepping during that window ABORTS before noteNotificationShown(), so no showing is spent on a card nobody
  // saw. (day-navigation.test.tsx asserts the record stays at shown: 0.)
  const armOffer =
    mapActive &&
    cameraReady &&
    !selectedMosque &&
    !selectedBurialGround &&
    // A card must not pop up over a schedule or calendar the reader just opened.
    !dockExpanded &&
    settingsLoaded &&
    // The introduction asks these same two questions with a screen's worth of context in
    // front of them, and it covers this one while it does. Arming here would spend a
    // showing on a card nobody can see — and, worse, could put the OS dialog on screen
    // behind the wizard. index.tsx already redirects a pending intro away from the map;
    // this is the guard for any path that doesn't go through it. See lib/intro.
    introStatus === 'done' && !firstRun && !finishedReading &&
    // The map lesson gets the screen to itself first — the moment it's dismissed this
    // flips true (if the rest still holds) and the gate below fires on its own,
    // so a skipped location/notification step in the wizard still gets its later, calmer
    // chance right after, exactly as the soft-ask asymmetry intends.
    !mapLessonPending &&
    clock.dayOffset === 0 &&
    clock.mode === 'live';
  const { locationMode } = settings;
  const notificationsEnabled = settings.notifications.enabled;

  // The gate: which offer — if any — may this launch make?
  //
  // The app has two soft asks and they share one screen, so they form an ORDERED QUEUE
  // with room for at most one card per launch. Two unprompted cards must never stack, and
  // showing them back-to-back in one session would read as an interrogation. Location goes
  // first because it is a prerequisite for the other being worth anything: a reminder for
  // the wrong city's Fajr is a reminder at the wrong time. Each hint keeps its OWN launch
  // counter (see lib/hints), so the notification card's one retry is not burned by the
  // launches the location card took — the queue defers it rather than consuming it.
  useEffect(() => {
    if (!armOffer || introOfferDone.current) return;
    let alive = true;
    const start = setTimeout(() => {
      void (async () => {
        const offer = await pickOffer(locationMode, notificationsEnabled);
        if (!alive || !offer) return;
        // Nothing may await between that liveness check and the hand-off: the user only
        // ever gets two showings, and recording one that a teardown then cancelled would
        // spend a showing on a sequence nobody saw. Commit first, persist afterwards.
        introOfferDone.current = true;
        const isLocation = offer.permission === 'location';
        setPhase(isLocation ? 'hint-location' : 'hint-notifications');
        void analytics.track(ANALYTICS_EVENTS.PERMISSION_CARD_SHOWN, {
          permission: offer.permission,
          showing: offer.showing,
        });
        await (isLocation ? noteLocationShown() : noteNotificationShown());
      })();
    }, HINT_DELAY_MS);
    return () => {
      alive = false;
      clearTimeout(start);
    };
  }, [armOffer, locationMode, notificationsEnabled]);

  const sig = computeSignature(settings);

  // The map lesson's currently-shown frame — built with the SAME sig, but through
  // demoFrame's own coarse cache (see lib/solar/demo-year), never through gridForDay:
  // running the lesson's three examples through the live grid cache below would evict
  // today's grid and hand the map a rebuild stutter the instant the lesson closes.
  // `avoid` is the user's real coordinates, since their location dot is genuinely on
  // screen here (LocationLayer draws it in both modes) — unlike the old standalone
  // demo, which had no dot to keep a pill clear of.
  // One lookup, shared by the frame here and the card near the bottom of the tree.
  // Both stepper handlers clamp `lessonIndex`, so it is always in range — but holding
  // the example as a VALUE rather than re-indexing at each use is what makes it
  // impossible for the card to describe a different month than the map is drawing.
  const lesson = MAP_LESSON_EXAMPLES[lessonIndex];
  const lessonFrame =
    cameraReady && gpuReady && mapLessonPending && lesson
    ? demoFrame(
        lesson.month,
        lessonToday,
        settings,
        sig,
        lonLatOf(coords),
      )
    : null;
  const lessonCaption = useMemo(() => {
    if (!lesson || !mapLessonPending) return null;
    return lessonFrame ?? demoMoment(demoDayStart(new Date(lessonToday).getFullYear(), lesson.month), settings);
  }, [lesson, mapLessonPending, lessonFrame, lessonToday, settings]);
  // Own shared value rather than reusing `nowFraction` — that one's effect is the
  // single owner of the live glide's timing (see its comment), and the lesson's fraction
  // is a plain snap, not a glide, so keeping them apart means neither has to know the
  // other exists.
  const lessonFraction = useSharedValue(lessonCaption?.fraction ?? 0);
  useEffect(() => {
    if (lessonCaption) lessonFraction.set(lessonCaption.fraction);
  }, [lessonCaption, lessonFraction]);

  // The whole-country prayer-time lattice is built when its overlay can draw.
  // Its thousands of adhan computations otherwise block the first map frame. Cached per day and
  // per compute-affecting setting in lib/solar/grid-cache, which also owns the
  // unresolved/unrounded override the field is built with; see that module for why the
  // grid deliberately does NOT use the user's polar and rounding choices.
  //
  // The cache is what makes day stepping usable: without it, stepping forward and back
  // would pay that cost twice for a grid that has not changed at all.
  //
  // That cost used to be paid in the SAME render pass as everything else, so stepping a
  // day bought a selection haptic and then a frozen screen: the date, the countdown, the
  // six times and the map's lines all appeared together, several hundred milliseconds
  // after the tap. No spinner could have covered it — JS is the thread that is blocked.
  // Deferring the day the FIELD is built for splits the two: the cheap, per-user work
  // below (userTimes, marks, the dock's date crown and countdown) commits on the tap,
  // and the whole-country lattice catches up in the low-priority pass right behind it.
  // The map trails by a beat instead of the whole screen stopping.
  // The user's own prayer times for today — drives the "next prayer", the day
  // marks under the slider, and the full list in the dock. Independent of the grid.
  const userTimes = useMemo(
    () => computePrayerTimes(coords, zonePrayerDate(clock.dayStart), settings),
    [coords, clock.dayStart, settings],
  );

  const tomorrowTimes = useMemo(() => computePrayerTimes(coords, zonePrayerDate(clock.dayStart, 1), settings),
    [coords, clock.dayStart, settings]);
  const previousTimes = useMemo(() => computePrayerTimes(coords, zonePrayerDate(clock.dayStart, -1), settings),
    [coords, clock.dayStart, settings]);
  // Like the widgets, advance at the live instant. Preview is inclusive so
  // selecting a timetable row keeps that prayer highlighted.
  const selectionTime = clock.mode === 'live' ? clock.now + 1 : clock.now;
  const next = useMemo<NextPrayer | null>(() => selectNextPrayer(userTimes, tomorrowTimes, selectionTime, previousTimes),
    [userTimes, tomorrowTimes, selectionTime, previousTimes]);
  const { latitude: userLat, longitude: userLon } = coords;
  const userPoint = useMemo<LonLat>(
    () => lonLatOf({ latitude: userLat, longitude: userLon }),
    [userLat, userLon],
  );
  const [selection, setSelection] = useState<(PrayerSelection & { scheduleStart: number }) | null>(null);
  const selectedPrayer = clock.mode === 'scrub' && selection?.at === clock.now ? selection : null;
  if (selection && !selectedPrayer) setSelection(null);
  const [settledCamera, setSettledCamera] = useState<MapCamera | null>(null);
  const examples = useMemo(() => seasonal ? ([5, 11] as const).map(m =>
    fajrExample(zonePrayerDate(lessonToday).getFullYear(), m, settings)) : [], [seasonal, lessonToday, settings]);
  const example = examples.find(item => item.month === month);
  const mapPoint = useMemo(() => seasonal ? lonLatOf(DEFAULT_COORDS) : userPoint, [seasonal, userPoint]);
  const offerPreview = !seasonal && firstRun && !mapTakenOver && clock.mode === 'live' && clock.dayOffset === 0;
  const liveInView = useMemo(() => {
    if (!offerPreview || !next || !settledCamera || !cameraReady || !gpuReady) return false;
    const live = buildLines(gridForDay(clock.dayStart, settings), clock.now, userPoint, [next.key]);
    const line = live.lines.features[0];
    if (!line) return false;
    const top = insets.top + navLaneTop + 36;
    const bottom = readingHeight + insets.bottom + 36;
    const point = visibleLineLabel({ x: -100, y: -100 }, projectedContour(line.geometry.coordinates), settledCamera, top, bottom);
    return insideLabelBand(point, settledCamera, top, bottom);
  }, [offerPreview, next, settledCamera, cameraReady, gpuReady, clock.dayStart, clock.now, settings, userPoint,
    insets.top, insets.bottom, navLaneTop, readingHeight]);
  const appointment = example?.instant ? { key: 'fajr' as const, at: example.instant } : offerPreview && !liveInView ? next : null;
  const appointmentAt = appointment?.at;
  const [playback, setPlayback] = useState(0);
  const [frameTime, setFrameTime] = useState<{ target: number; instant: number } | null>(null);
  const animatePass = opening && mapActive && mapPainted && gpuReady && cameraReady && !reduceMotion && !trouble;
  useEffect(() => {
    if (!animatePass || !appointmentAt) return;
    const started = performance.now();
    const timer = setInterval(() => {
      const fraction = Math.min(1, (performance.now() - started) / 2300);
      setFrameTime({ target: appointmentAt, instant: appointmentAt - (1 - fraction) * 8 * 60_000 });
      if (fraction === 1) clearInterval(timer);
    }, 80);
    return () => clearInterval(timer);
  }, [animatePass, appointmentAt, playback]);
  const mapNow = (animatePass && frameTime?.target === appointmentAt ? frameTime?.instant : undefined)
    ?? appointmentAt ?? clock.now;
  const mapDayStart = appointment ? startOfZoneDay(mapNow) : clock.dayStart;
  const mapDayLength = appointment ? zoneDayLength(mapDayStart) : clock.dayLength;
  const appointmentFraction = useSharedValue(0);
  useEffect(() => { appointmentFraction.set((mapNow - mapDayStart) / mapDayLength); },
    [mapNow, mapDayStart, mapDayLength, appointmentFraction]);
  // A post-midnight prayer needs the originating schedule's grid. The sky
  // and clock still follow the instant's actual civil day.
  const gridDay = selectedPrayer?.scheduleStart ?? mapDayStart;
  const deferredDay = useDeferredValue(gridDay);
  const fieldDayStart = example?.dayStart ?? deferredDay;
  // During that one trailing pass `fieldDayStart` is still the previous day while
  // `clock.now` has already moved to the new one — and buildLines contours (prayerTime −
  // now) per cell, so feeding it the two mismatched would paint a frame of nonsense.
  // Carry the time-of-day across instead: the field keeps drawing the day it has, at the
  // instant it is already showing, until its own day arrives. On a scrub (same day) the
  // two are always equal and this is exactly today's behaviour.
  const fieldNow =
    seasonal ? mapNow : fieldDayStart + (mapNow - gridDay);
  // What the cards floating on this map are painted with. Derived from the sky at the
  // reader's OWN location for the instant being viewed, so the dock and the nav discs belong
  // to the ground under them at every hour instead of only at noon — see lib/solar/sky-chrome.
  // Computed here, once, and handed to all of them: the whole point is that they cannot
  // disagree with each other.
  const sky = skyChromeAt(scheme, coords.latitude, coords.longitude, new Date(clock.now));
  // Re-wrapped on the COLOURS rather than passed straight through. `clock.now` moves every
  // tick and every scrub step, so the raw object would be a new identity on each one and
  // re-render every card on the map for a colour that quantises to the same value anyway.
  const skyChrome = useMemo(
    () => ({ surface: sky.surface, cardGlass: sky.cardGlass }),
    [sky.surface, sky.cardGlass],
  );

  const mosquePoints = useMemo<readonly LonLat[]>(
    () => gpuReady && settings.showMosques ? getMosques().map((m) => [m.lng, m.lat]) : NO_MOSQUE_POINTS,
    [gpuReady, settings.showMosques],
  );
  const grid = useMemo(
    () => {
      if (!cameraReady || !gpuReady || mapLessonPending) return null;
      if (example) return example.instant ? seasonalGrid(example.dayStart, settings) : null;
      return gridForDay(fieldDayStart, settings);
    },
    // A cosmetic settings change re-runs this memo, but gridForDay returns the SAME
    // cached object for an unchanged signature — so `grid`'s identity, and every memo
    // downstream of it, stays stable.
    [cameraReady, gpuReady, mapLessonPending, fieldDayStart, settings, example],
  );

  // The user's dot as [lon, lat] — anchors the Skia arrival bloom and keeps each prayer
  // line's label pill clear of the dot. Memoised on the two PRIMITIVES rather than on
  // `coords`, so a new coords object carrying the same position doesn't churn every
  // overlay memo downstream. It is the one conversion of the user's position into
  // MapLibre order in this file; `solar` below takes the result rather than spelling
  // `[longitude, latitude]` a second time.
  // Outside the box the home view frames, so the dot is not on the map the reader opens to.
  // Only a GPS fix can land here — every city in the picker is Swedish, and the no-location
  // fallback is Stockholm. A dot just outside the box (Oslo) may still be in view past the
  // fit's padding; offering the flight there anyway costs nothing.
  const readerAbroad = userLon < WEST || userLon > EAST || userLat < SOUTH || userLat > NORTH;
  // The sweeping prayer lines for this instant — the level-0 contour of (prayerTime −
  // now) per prayer (appears/sweeps/vanishes on its own). Computed in JS here (cheap
  // arithmetic on the cached grid); the Skia overlay projects them to screen-space paths
  // on the UI thread, and the labels anchor the marker overlay's pills.
  // `avoid` keeps each line's pill clear of the user's dot (see buildLines): when a
  // prayer's line sweeps through the user's city the pill would otherwise sit right
  // on the brass dot + city name.
  const focusPrayer = seasonal ? 'fajr' : offerPreview ? next?.key : undefined;
  const solar = useMemo(() => grid && buildLines(grid, fieldNow, mapPoint, focusPrayer ? [focusPrayer] : undefined),
    [grid, fieldNow, mapPoint, focusPrayer]);
  const prayerLines = useMemo<PrayerLineData[]>(
    () =>
      solar?.lines.features.map((f) => ({
        prayer: f.properties.prayer,
        polylines: f.geometry.coordinates,
      })) ?? [],
    [solar],
  );

  // The map lesson and the first-run preview have separate clocks. Suspend
  // wall-time sampling until the live overlays actually consume it.
  const drawingLiveMap = mapVisible && !!solar && !appointment;
  // The single owner of nowFraction. Keeping every nowFraction write in ONE effect is
  // deliberate — the React Compiler forbids mutating a shared value across multiple
  // effects. (It used to share the job with the daybreak intro; see the note at the top.)
  useEffect(() => {
    if (!drawingLiveMap) return;
    if (clock.mode !== 'live') {
      nowFraction.set(clock.fraction);
      return;
    }
    // Read wall time on each sample so a delayed timer never accumulates drift.
    // Only the drawing clock changes here. Prayer calculations stay on useSolarClock.
    const sample = () => Math.min(1, Math.max(0, (Date.now() - clock.dayStart) / clock.dayLength));
    nowFraction.set(sample());
    if (idleInterval) {
      const timer = setInterval(() => nowFraction.set(sample()), idleInterval);
      return () => clearInterval(timer);
    }
    // While moving or zoomed in, start at the actual instant even when a
    // gesture begins halfway through the current 30-second clock tick.
    const target = Math.min(1, clock.fraction + LIVE_TICK_MS / clock.dayLength);
    const remaining = clock.dayStart + target * clock.dayLength - Date.now();
    if (remaining <= 0) return;
    nowFraction.set(withTiming(target, {
      duration: remaining,
      easing: Easing.linear,
      reduceMotion: ReduceMotion.Never,
    }));
    return () => cancelAnimation(nowFraction);
  }, [clock.fraction, clock.mode, clock.dayStart, clock.dayLength, drawingLiveMap, nowFraction, idleInterval]);

  const openingCamera = useMemo(() => opening && readingHeight
    ? openingSwedenCamera(viewportSize.width, viewportSize.height, readingHeight) : null,
    [opening, readingHeight, viewportSize]);
  const framed = useRef('');
  useEffect(() => {
    if (!firstRun || !cameraReady || !readingHeight || mapTakenOver) return;
    const contour = prayerLines.find(line => line.prayer === next?.key);
    const key = opening ? [viewportSize.width, viewportSize.height, readingHeight].join('/') : userPoint.join(',') + (contour ? ':line' : ':city');
    if (key === framed.current) return;
    framed.current = key;
    if (openingCamera) {
      cameraRef.current?.jumpTo(openingCamera);
      return;
    }
    const bounds = readingBounds(userPoint, contour?.polylines);
    cameraRef.current?.fitBounds(bounds, { padding: { top: insets.top + navLaneTop, right: 12,
      bottom: readingHeight + insets.bottom + 16, left: 12 }, duration: reduceMotion || trouble ? 0 : 450 });
  }, [firstRun, opening, cameraReady, readingHeight, userPoint, prayerLines, next?.key, insets.top, insets.bottom,
    navLaneTop, reduceMotion, trouble, mapTakenOver, viewportSize, openingCamera]);
  // The polar daylight boundary for this date: in summer the midnight-sun line (sun never
  // sets), in winter the polar-night line (sun never rises) — the latitude past which
  // sunrise/fajr/maghrib/ishaʾ have no defined time, so their sweeping lines simply stop.
  // Null near the equinoxes when it climbs off the top of the map. Derived from the day's
  // solar declination; coincides with adhan's NaN boundary (see polar-boundary.test.ts).
  // Keyed to the FIELD's day, not the dock's: it is drawn on the map beside the lines it
  // explains, so it has to arrive with them rather than a pass ahead of them.
  const polarBoundary = useMemo(
    () => polarBoundaryFor(new Date(fieldDayStart + clock.dayLength / 2)),
    [fieldDayStart, clock.dayLength],
  );

  const [lookup, setLookup] = useState<NamedLocation | null>(null);
  const [search, setSearch] = usePlaceSearch();
  const cityPreview = useCityPreview({
    camera: cam,
    cameraRef,
    top: insets.top + navLaneTop + 48,
    bottom: fitPadding.bottom,
    reduceMotion: reduceCityMotion,
  });
  function previewCity(place: NamedLocation) {
    if (!cityPreview.select(place)) return false;
    prayerDockRef.current?.collapse();
    setSelectedMosque(null);
    setSelectedBurialGround(null);
    setLineMessage(null);
    resetPending.current = false;
    return true;
  }
  // Wait for the map to regain focus before moving the camera. Back, swipe
  // and accessibility escape return without a result and leave the map alone.
  const previewSearchResult = useEffectEvent((place: NamedLocation) => {
    setSearch(null);
    previewCity(place);
  });
  const searchResult = search?.result;
  useEffect(() => {
    if (!isFocused || !searchResult || widgetTarget) return;
    const frame = requestAnimationFrame(() => previewSearchResult(searchResult));
    return () => cancelAnimationFrame(frame);
  }, [isFocused, searchResult, widgetTarget]);

  const previewPlace = lookup ?? cityPreview.shown;
  const previewActive = !!cityPreview.destination || cityPreview.returning;
  const cityPin = !cityPreview.returning && cityPreview.destination === cityPreview.shown ? cityPreview.shown : null;
  // Wherever we print a place's name ourselves (FirstCityLabel), the basemap's copy is
  // filtered out, or the two overprint each other.
  const labelled = seasonal ? DEFAULT_COORDS : firstRun ? place : cityPin;
  const mapStyle = useMemo(() => firstRun || labelled ? firstRunMapStyleJsonFor(scheme, opening, labelled)
    : nordicMapStyleJsonFor(scheme), [firstRun, scheme, opening, labelled]);
  const pin = useSharedValue<{ x: number; y: number } | null>(null);
  const lookupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holding = useRef(false);
  // A native long press can arrive late. Only accept it while the same
  // single-finger touch is still down on the map, never on a floating control.
  const mapTouchActive = useRef(false);
  // MapLibre delays onPress to rule out double taps. Track a tap on the
  // exposed map separately so dismissal can start on the finger-up event.
  const dockTap = useRef<{ x: number; y: number; sequence: number } | null>(null);
  const dismissedDockTap = useRef(false);

  const showPoint = (lon: number, lat: number) => {
    const { place, distanceKm } = nearestPlace(lat, lon);
    let name = `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`;
    if (distanceKm < 2) name = placeTitle(place);
    else if (distanceKm < 25) name = `Nära ${placeTitle(place)}`;
    setLookup({ name, latitude: lat, longitude: lon });
  };
  const finishLookup = useCallback(() => {
    mapTouchActive.current = false;
    dockTap.current = null;
    if (!holding.current) return;
    holding.current = false;
    if (lookupTimer.current !== null) clearTimeout(lookupTimer.current);
    lookupTimer.current = null;
    pin.set(null);
    setLookup(null);
  }, [pin]);
  useEffect(() => {
    if (!mapActive) finishLookup();
  }, [mapActive, finishLookup]);
  useEffect(() => () => {
    if (lookupTimer.current !== null) clearTimeout(lookupTimer.current);
  }, []);
  // The countdown belongs to the saved location and the current day. A warm link
  // can arrive with another town, a different date or the picker still on screen.
  function returnToLive() {
    setSelection(null);
    finishLookup();
    setSearch(null);
    cityPreview.close(true);
    setSelectedMosque(null);
    setSelectedBurialGround(null);
    setLineMessage(null);
    prayerDockRef.current?.dismissCalendar();
    clock.reset();
  }
  const onCountdownLink = useEffectEvent(({ url }: { url: string }) => {
    if (url === PRAYER_COUNTDOWN_URL) returnToLive();
  });
  useEffect(() => {
    const subscription = Linking.addEventListener('url', onCountdownLink);
    return () => subscription.remove();
  }, []);

  const dismissLesson = () => {
    introOfferDone.current = true;
    setIntroduceDock(true);
    dismissMapLesson();
  };
  const placeCardOpen = !!((settings.showMosques && selectedMosque) ||
    (settings.showBurialGrounds && selectedBurialGround));
  const hintOpen = phase === 'hint-location' || phase === 'hint-notifications';
  function closeCityPreview() {
    finishLookup();
    setSelectedMosque(null);
    setSelectedBurialGround(null);
    setLineMessage(null);
    cityPreview.close();
  }
  usePendingBack(!!lookup || previewActive || placeCardOpen || hintOpen || mapLessonPending ||
    dockExpanded || clock.mode === 'scrub', () => {
    if (previewActive) closeCityPreview();
    else if (lookup) finishLookup();
    else if (placeCardOpen) {
      setSelectedMosque(null);
      setSelectedBurialGround(null);
    } else if (hintOpen) setPhase('done');
    else if (mapLessonPending) {
      if (lessonIndex > 0) setLessonIndex(lessonIndex - 1);
      else dismissLesson();
    } else if (dockExpanded) prayerDockRef.current?.collapse();
    else clock.reset();
  });

  const pinStyle = useAnimatedStyle(() => {
    const point = pin.get();
    return { opacity: point ? 1 : 0, transform: [
      { translateX: (point?.x ?? 0) - 12 }, { translateY: (point?.y ?? 0) - 24 },
    ] };
  });
  const cityPinStyle = useAnimatedStyle(() => {
    const point = cityPin && project(cityPin.longitude, cityPin.latitude, cam.get());
    return { transform: [
      { translateX: (point?.x ?? 0) - 12 }, { translateY: (point?.y ?? 0) - 24 },
    ] };
  });
  const preview = useMemo(() => {
    if (!previewPlace) return null;
    const times = computePrayerTimes(previewPlace, zonePrayerDate(clock.dayStart), settings);
    const yesterday = computePrayerTimes(previewPlace, zonePrayerDate(clock.dayStart, -1), settings);
    const tomorrow = computePrayerTimes(previewPlace, zonePrayerDate(clock.dayStart, 1), settings);
    return { times, tomorrow, yesterday };
  }, [previewPlace, clock.dayStart, settings]);
  const dockTimes = preview?.times ?? userTimes;
  const marks = useMemo<DayMark[]>(() => {
    const out: DayMark[] = [];
    for (const key of PRAYER_ORDER) {
      const at = dockTimes[key].getTime();
      if (!Number.isFinite(at)) continue;
      // Fraction of the *real* Stockholm day (23/24/25 h), so the marks stay aligned with
      // the scrubber thumb on the two DST days — a fixed 24 h would drift them by an hour.
      const f = (at - clock.dayStart) / clock.dayLength;
      if (f >= 0 && f <= 1) out.push({ key, fraction: f });
    }
    return out;
  }, [dockTimes, clock.dayStart, clock.dayLength]);

  // A tick or scrub changes which slot is next, but the three preview timetables
  // stay valid until the place, day or calculation settings change.
  const dockNext = preview
    ? selectNextPrayer(preview.times, preview.tomorrow, selectionTime, preview.yesterday)
    : next;

  const fajrEnd = clock.mode === 'live' ? activeFajrEnd(clock.now, [
    preview?.yesterday ?? previousTimes, dockTimes, preview?.tomorrow ?? tomorrowTimes,
  ]) : null;
  const summary = fajrEnd ?? dockNext;
  let comparison: string | undefined;
  if (cityPin && cityPin === previewPlace && preview && !locationIsFallback && place && !locationIsCached) {
    // A selected instant can survive a city switch. Only use it if it belongs
    // to the displayed city's timetable, including an explicit Shurūq tap.
    const schedule = selectedPrayer?.scheduleStart ?? clock.dayStart;
    const displayed = schedule < clock.dayStart ? preview.yesterday
      : schedule > clock.dayStart ? preview.tomorrow : preview.times;
    if (selectedPrayer && displayed[selectedPrayer.key].getTime() === selectedPrayer.at) {
      const home = schedule < clock.dayStart ? previousTimes : schedule > clock.dayStart ? tomorrowTimes : userTimes;
      comparison = cityComparison(selectedPrayer, home, placeLabel);
    } else if (summary) {
      const home = summary.previousDay ? previousTimes : summary.nextDay ? tomorrowTimes : userTimes;
      comparison = cityComparison(summary, home, placeLabel);
    }
  }

  const forecast = useWeather(settingsReady && settings.showWeather && mapPainted && !mapLessonPending,
    appActive, previewPlace ?? coords);
  const localWeather = previewPlace || !locationIsFallback ? forecast : undefined;
  const conditions = localWeather?.at(clock.now);

  function selectPrayer(event: PrayerSelection, scheduleStart?: number) {
    if (!Number.isFinite(event.at)) return;
    const point = previewPlace ?? coords;
    const from = cam.get();
    const top = insets.top + navLaneTop + 40;
    const bottom = fitPadding.bottom + dockTravel.get() + 24;
    const city = { lon: point.longitude, lat: point.latitude, zoom: from.zoom };
    if (cameraReady && !mapMoving.current && !cityIsInView(from, city, top, bottom)) {
      const target = cityCameraTarget(from, city, top, bottom);
      cameraRef.current?.easeTo({
        center: [target.lon, target.lat], zoom: from.zoom,
        duration: reduceMotion ? 0 : cameraTravelMs(from, target),
      });
    }
    if (selectedPrayer?.key !== event.key || selectedPrayer.at !== event.at) hapticSelection();
    setSelection({ ...event, scheduleStart: scheduleStart ?? clock.dayStart });
    clock.previewInstant(event.at);
  }

  function stepPrayer(direction: 1 | -1) {
    const days: Parameters<typeof adjacentPrayer>[0] = preview ? [preview.yesterday, preview.times, preview.tomorrow]
      : [previousTimes, userTimes, tomorrowTimes];
    const event = adjacentPrayer(days, clock.now, direction);
    if (event) selectPrayer(event, addZoneDays(clock.dayStart, event.scheduleOffset));
  }

  const openWidgetShortcut = useEffectEvent(() => {
    router.setParams({ shortcut: undefined, calendar: undefined });
    returnToLive();
    if (widgetTarget === 'calendar') {
      router.setParams({ calendar: 'open' });
    } else if (widgetTarget === 'manen' || widgetTarget === 'qibla') {
      router.push(widgetTarget === 'manen' ? '/manen' : '/qibla');
    }
  });
  useEffect(() => {
    if (!widgetTarget || !mapActive || !settingsLoaded || firstRun || mapLessonPending) return;
    // Allow the native stack to finish dismissing before targeting the dock.
    // Cancel a pending handoff if a newer link replaces it or focus is lost.
    const frame = requestAnimationFrame(() => openWidgetShortcut());
    return () => cancelAnimationFrame(frame);
  }, [widgetTarget, mapActive, settingsLoaded, firstRun, mapLessonPending]);

  // The user's next prayer drives the emphasised line/pill on the map (only when
  // it's today — tomorrow's Fajr has no line sweeping the country yet).
  const nextKey = selectedPrayer?.key ?? (next && !next.nextDay && !next.previousDay ? next.key : null);

  // "About to begin": when the viewed instant is within the breathing window of the
  // next prayer, its line's halo breathes (see PrayerLine). Works in scrub too — parking
  // the thumb just before a prayer shows the same signal the live map gives.
  const imminentKey =
    nextKey != null && next != null && next.at - clock.now <= IMMINENT_WINDOW_MS
      ? nextKey
      : null;

  // The live countdown changes with the arrival bloom, even between 30 s
  // ticks. A city preview can reach its prayer first, but only a real local
  // arrival should radiate from the user's dot.
  const [arrival, setArrival] = useState<PrayerArrival | null>(null);
  const localAt = next?.at;
  const localKey = next?.key;
  const boundary = Math.min(localAt ?? Infinity, dockNext?.at ?? Infinity, fajrEnd?.at ?? Infinity);
  const resetClock = clock.reset;
  useEffect(() => {
    if (!mapActive || clock.mode !== 'live' || !Number.isFinite(boundary)) return;
    const id = setTimeout(() => {
      if (localKey && localAt === boundary) setArrival({ prayer: localKey, id: boundary });
      resetClock();
    }, Math.max(0, boundary - Date.now()));
    return () => clearTimeout(id);
  }, [boundary, localAt, localKey, clock.mode, mapActive, resetClock]);

  // Every prayer the lean answers to — the five, never Shurūq (a marker closing Fajr's
  // window, not a prayer) — from yesterday to tomorrow. Yesterday is not decoration: a
  // prayer that falls after midnight belongs to yesterday's schedule, so `userTimes` drops
  // it the moment the live day rolls over, and the map would snap out of its lean at 00:00
  // with the prayer still twenty minutes away. Keyed to the REAL today, so stepping through
  // days in the dock recomputes nothing.
  const approachInstants = useMemo(() => {
    const out: number[] = [];
    for (const offset of [-1, 0, 1]) {
      const times = computePrayerTimes(coords, zonePrayerDate(clock.todayStart, offset), settings);
      for (const key of NOTIFY_PRAYERS) {
        const at = times[key].getTime();
        if (Number.isFinite(at)) out.push(at);
      }
    }
    return out;
  }, [coords, clock.todayStart, settings]);

  // THE LEAN: bring the camera to where lib/map/approach says it should be right now, or
  // leave it alone. Run on every live tick (with each scale change eased natively)
  // and whenever one of its gates changes.
  //
  // It holds still — sends nothing — unless the map is the reader's live view of today and
  // the camera is the app's to move:
  //   • live mode only. Scrubbing or another day holds the camera where it is; "Nu" brings
  //     it back to the live pose. A camera pumping in and out under a dragging thumb would
  //     make the lines unreadable exactly when the reader is reading them.
  //   • never once the reader has moved the map (`moved`), and never mid-gesture or
  //     mid-reset: their hand outranks the clock, always.
  //   • never toward a place the reader did not choose (the Stockholm fallback), never
  //     offline (a lean would ask for tiles the cache may not hold, for a decoration), and
  //     not during the map lesson, whose tight Sweden framing is the point of it.
  // Reduce Motion zeroes the lean rather than freezing it: a scale animation is precisely
  // what that setting exists to stop, and a map already leaned in goes home without one.
  const reconcileLean = useEffectEvent(() => {
    if (firstRun) return;
    const home = initialFrame.current;
    const camera = cameraRef.current;
    if (!home || !camera || !cameraReady || moved || resetPending.current) return;
    if (!mapActive || clock.mode !== 'live' || mapLessonPending || previewPlace || previewActive || searchResult) return;
    if (locationIsFallback || offline || mapMoving.current) return;
    if (clock.now < leanSuspendedUntil.current) return;

    const homeCam: MapCamera = { ...home, width: viewportSize.width, height: viewportSize.height };
    const { delta, camera: target } = reduceMotion
      ? { delta: 0, camera: homeCam }
      : approachPose({
          now: clock.now,
          instants: approachInstants,
          home: homeCam,
          anchor: { lon: userPoint[0], lat: userPoint[1] },
          bottomPad: collapsedDock,
          topPad: insets.top + navLaneTop + 64,
        });
    const step = delta - appliedLean.current;
    // A lean that has run out must land exactly home, however small the last step.
    if (Math.abs(step) < APPROACH_MIN_STEP && !(delta === 0 && appliedLean.current !== 0)) return;

    // No visible travel on a cold launch: while the reveal cover is still up the map opens
    // already leaned in — the rule that retired the daybreak intro (REMOVED 2026-08-10, at
    // the top of this file): opening the app shows the present, it does not travel to it.
    const duration = !mapPainted || reduceMotion ? 0 : approachEaseMs(step);
    appliedLean.current = delta;
    restFrame.current = { lon: target.lon, lat: target.lat, zoom: target.zoom };
    // v11's `center` is the PADDED target, so hand it the point that belongs above the
    // dock padding — see paddedCentre and viewportCentreFromBounds.
    const centre = paddedCentre(target, fitPadding.bottom);
    camera.easeTo({
      center: [centre.lon, centre.lat],
      zoom: target.zoom,
      padding: fitPadding,
      duration,
      easing: 'ease',
    });
  });
  useEffect(() => {
    reconcileLean();
  }, [
    clock.now,
    clock.mode,
    mapActive,
    cameraReady,
    moved,
    mapLessonPending,
    reduceMotion,
    offline,
    locationIsFallback,
    approachInstants,
    viewportSize,
    userPoint,
    collapsedDock,
    insets.top,
    navLaneTop,
    homeEpoch,
  ]);

  // The user pans and zooms freely within the camera's leash (<Camera maxBounds>, see
  // lib/map/camera-bounds). The settled handler below only records the initial framing and
  // drives the "Återställ" reset chip when the user has drifted from it.
  // While the map is moving, track the live camera so the overlays follow it:
  // both the Skia field canvas and the RN marker layer read the `cam` shared
  // value and re-project on the UI thread, so no React render happens per frame.
  // The camera has started moving — see `mapMoving`. Fires for gestures and for our own
  // fitBounds animations alike, and both are moments where a field rebuild is unwelcome.
  const onRegionWillChange = useCallback(() => {
    mapMoving.current = true;
    setIdleInterval(0);
    tapSequence.current += 1;
  }, []);

  const onRegionIsChanging = useCallback(
    (e: NativeSyntheticEvent<ViewStateChangeEvent>) => {
      const { zoom, bounds } = e.nativeEvent;
      if (zoom > 1) {
        const [west, south, east, north] = bounds;
        const c = viewportCentreFromBounds(west, south, east, north);
        // The Skia overlay AND the marker layer both read `cam` on the UI thread, so a
        // live pan needs no per-frame React state. Settling does not need a second copy.
        publishCamera({
          lon: c.lon,
          lat: c.lat,
          zoom,
          width: viewportSize.width,
          height: viewportSize.height,
        });
      }
    },
    [publishCamera, viewportSize.width, viewportSize.height],
  );

  const settleCityPreview = cityPreview.settle;
  const onRegionDidChange = useCallback(
    (e: NativeSyntheticEvent<ViewStateChangeEvent>) => {
      // At rest again. Do this before any of the early returns below: every one of them is
      // a legitimate settle, and a tick held back during the gesture must be collected on
      // all of them or the clock waits for the next 30 s boundary. `flush` is a no-op when
      // nothing was held back, so an ordinary pan does not rebuild the field on settle.
      mapMoving.current = false;
      flushClock();
      // The reader has moved the map. Offline, whatever is now in view may be tiles the
      // ambient cache never held, so stop claiming the basemap is complete until MapLibre
      // says so again (noteFullRender). Online this is irrelevant — `trouble` reads it only
      // when offline — so the ordinary pan pays one setState React bails out of.
      if (offline) setMapComplete(false);
      const { zoom, bounds } = e.nativeEvent;
      settledZoom.current = zoom;
      setIdleInterval(idleSolarInterval(zoom));
      const [west, south, east, north] = bounds;
      const vc = viewportCentreFromBounds(west, south, east, north);
      // Feed the overlay the UNPADDED viewport centre (from bounds), not MapLibre's
      // reported `center` (which is the padded camera target in v11/GL JS) — see
      // viewportCentreFromBounds's comment.
      if (zoom > 1) {
        const next = {
          lon: vc.lon,
          lat: vc.lat,
          zoom,
          width: viewportSize.width,
          height: viewportSize.height,
        };
        publishCamera(next);
        if (firstRun && !mapTakenOver) {
          setSettledCamera(previous => previous && sameFrame(previous, next) &&
            previous.width === next.width && previous.height === next.height ? previous : next);
        }
        if (!cameraReady) setCameraReady(true);
        // Deliberately not awaited: the handler's job is to move the map's overlays, not to
        // wait on a diagnostic. The sequence check is what keeps the answer honest — a settle
        // is very often followed straight away by another gesture, and a reading taken across
        // that reports a drift nobody has (measured: 253 dp of pure fiction from two swipes).
        const seq = publishSeq.current;
        void reportProjectionDrift(
          mapRef.current,
          next,
          undefined,
          () => publishSeq.current === seq,
        );
      }
      // The first qualifying settled event (zoom > 1) is the initial fit. Record it
      // as the comparison anchor for the "moved?" detector below; never enforce.
      const frame: Frame = { lon: vc.lon, lat: vc.lat, zoom };
      if (zoom > 1 && settleCityPreview({ ...frame, width: viewportSize.width, height: viewportSize.height }, e.nativeEvent.userInteraction)) return;
      if (initialFrame.current === undefined) {
        if (zoom > 1) {
          initialFrame.current = frame;
          restFrame.current = frame;
        }
        return;
      }

      // THE BUG THIS FIXES: the chip came back the instant it was pressed.
      //
      // "Home" used to be a SAMPLE — the frame that happened to land at mount — while
      // pressing Återställ runs a fresh fitBounds. The two need not agree. The padding
      // is `collapsedDock + DOCK_MARGIN`, and collapsedDock carries `insets.bottom`,
      // which is 0 on the first render and settles once the safe-area provider
      // measures; MapLibre's own camera constraints can nudge the result too. Land
      // more than 0.5° or 0.05 zoom off the sample and `drifted` reads true again, so
      // the settled event that ends the reset animation puts the chip straight back.
      //
      // So a reset RE-ANCHORS rather than being measured against the old sample: home
      // is wherever "Visa hela Sverige" actually just put us. That also makes the chip
      // mean what it says — shown only when the map differs from home — no matter how
      // the framing drifts over the life of the screen.
      if (resetPending.current) {
        // Unless the user grabbed the map mid-flight: then this settled event is
        // theirs, not the animation's, and re-anchoring would quietly adopt wherever
        // they dragged to as the new home.
        if (e.nativeEvent.userInteraction) {
          resetPending.current = false;
        } else {
          if (zoom > 1) {
            initialFrame.current = frame;
            restFrame.current = frame;
            appliedLean.current = 0;
            // The reader asked for the whole country; don't lean back in on the next tick.
            // Nothing to suspend outside a window: this is then simply `now`.
            leanSuspendedUntil.current = approachWindowEnd(Date.now(), approachInstants);
            resetPending.current = false;
            if (moved) setMoved(false);
          }
          return;
        }
      }

      // THE BUG THIS FIXES: "Återställ" was already on screen at launch, on a map the
      // user had never touched.
      //
      // Only a GESTURE may raise the chip. Everything that moves the camera during
      // startup is the app's own doing: the initial fitBounds re-runs as `insets.bottom`
      // lands (0 on the first render, real once the safe-area provider measures), the
      // viewport is remeasured by onLayout, and MapLibre clamps the result to
      // maxBounds/minZoom once the style loads. Any one of those settles further from
      // the sampled anchor than the 0.5°/0.05 thresholds below, and the chip appeared —
      // claiming "you moved the map" about a move the user did not make.
      //
      // A settle the user did not cause is therefore not drift; it IS home, so re-anchor
      // to it. Only while the chip is down: a spontaneous settle arriving mid-drift must
      // not quietly adopt the view the user panned to as the new home (that is the same
      // trap the resetPending branch above guards).
      //
      // With ONE exception, and it is the lean's own landing (see `restFrame`). That settle
      // is the app's doing too, but it must not become home: home would then be the leaned
      // view, and the next tick would lean in on top of it. Neither re-anchors; the lean's
      // pose is simply confirmed as the one the app is holding.
      //
      // Which of the two a settle is — the lean landing, or a re-fit of home — is decided
      // by which pose it lands NEARER: the lean's aim, or home. Both are known exactly, and
      // a lean is never closer to home than half its own step, so even a single tick's
      // 0.0125-level breath is told apart. This replaced a time deadline ("a settle inside
      // the lean's flight time is the lean"), which had the cold launch exactly wrong: the
      // lean is applied at once on the first settle, and the re-fit that follows when the
      // safe-area insets land arrived inside the window — so it was taken for the lean's
      // landing, home was never re-anchored to the real framing, and every lean after that
      // (and the return to home when the prayer had passed) aimed at the frame WITHOUT the
      // dock clearance, Malmö under the card.
      if (!e.nativeEvent.userInteraction) {
        if (moved || zoom <= 1) return;
        const rest = restFrame.current;
        if (
          appliedLean.current !== 0 &&
          rest !== undefined &&
          frameDistance(frame, rest) <= frameDistance(frame, initialFrame.current)
        ) {
          restFrame.current = frame;
          return;
        }
        if (appliedLean.current === 0 && frameDistance(frame, initialFrame.current) <= 0.01) return;
        initialFrame.current = frame;
        restFrame.current = frame;
        appliedLean.current = 0;
        // A new home: work the lean out afresh against it.
        setHomeEpoch((n) => n + 1);
        return;
      }

      // Show the Reset chip as soon as the user has clearly moved off the view the app is
      // holding — home plus the current lean, not bare home, or the lean itself would read
      // as the reader having moved. If they pan/zoom BACK close to it the chip can
      // disappear again. Thresholds are sameFrame's.
      const drifted = !sameFrame(frame, restFrame.current);
      if (drifted !== moved) setMoved(drifted);
    },
    [
      publishCamera, firstRun, mapTakenOver,
      viewportSize.width,
      viewportSize.height,
      cameraReady,
      moved,
      flushClock,
      offline,
      approachInstants,
      settleCityPreview,
    ],
  );

  function revealPlace(event: LayoutChangeEvent) {
    const pending = pendingCard.current;
    const card = event.nativeEvent.layout;
    if (!pending || pending.place !== (selectedMosque ?? selectedBurialGround) ||
        card.width <= 0 || card.height <= 0) return;
    // Once per selection. Never pull the map back after a gesture or a relayout.
    pendingCard.current = null;
    if (pending.sequence !== tapSequence.current || mapMoving.current || !mapActive || !cameraReady) return;
    const from = cam.get();
    const target = placeCardCameraTarget(from, pending.place, card, insets.top + navLaneTop + 48);
    if (!target) return;
    cameraRef.current?.easeTo({
      center: [target.lon, target.lat], zoom: target.zoom,
      duration: reduceCityMotion ? 0 : cameraTravelMs(from, target),
    });
  }

  // Tap the map: put a card or the dock away, or name the line under the finger. The
  // handler reads this render's lines and times, so it is rebuilt every render, but <Map>
  // always receives the same function: a fresh onPress on every clock tick and scrub step
  // would void the compiler's memo of the whole <Map> element and re-render every layer.
  const handleBackgroundPress = (event: PressEvent, city?: NamedLocation): void => {
    setSelectedMosque(null);
    setSelectedBurialGround(null);
    // A miss dismisses the dock before showing a line hint.
    if (prayerDockRef.current?.collapse()) {
      setLineMessage(null);
      return;
    }
    if (!cameraReady || mapLessonPending) return;
    const [x, y] = event.point;
    const point = { x, y };
    // A direct line tap still wins where the wash crosses a label. Avoid
    // letting the wider tolerance for thin lines swallow nearby city names.
    let distance = city ? 6 : 22;
    let message: string | null = null;
    if (settings.showQibla) {
      const arc = greatCirclePoints(coords, KAABA, 96).slice(0, 32);
      const d = distanceToLine(point, arc, cam.get());
      if (d < distance) {
        distance = d;
        message = `Linjen visar qibla – riktningen mot Kaba i Mecka. Från ${placeLabel}: ${Math.round(qiblaDistanceKm(coords)).toLocaleString('sv-SE')} km.`;
      }
    }
    // Measured where the lines are DRAWN: between live rebuilds they have drifted west
    // with the sun (see driftedCamera), by hundreds of pixels at city zoom.
    const preview = clock.mode === 'scrub';
    const camera = cam.get();
    const drawnAt = solarRenderInstant(clock.dayStart + nowFraction.get() * clock.dayLength, clock.dayStart, camera.zoom, preview);
    const lineCamera = driftedCamera(camera, solarDrift(drawnAt, fieldNow, preview));
    // Not before `gpuReady`: until then the lines are not drawn, and a tap must not explain
    // a line the reader cannot see.
    for (const line of gpuReady ? prayerLines : []) {
      for (const path of line.polylines) {
        const d = distanceToLine(point, path, lineCamera);
        if (d < distance) {
          distance = d;
          const time = userTimes[line.prayer];
          const localTime = Number.isFinite(time.getTime()) ? ` I ${placeLabel}: ${formatTime(time)}.` : '';
          message = `${PRAYER_LABELS[line.prayer]} · ${PRAYER_SWEDISH_NAMES[line.prayer]}. Linjen visar var ${line.prayer === 'sunrise' ? 'solen går upp' : 'bönetiden börjar'} vid kartans valda tid.${localTime}`;
        }
      }
    }
    if (message) {
      hapticLight();
      setLineMessage({ text: message, id: Date.now() });
    } else if (city) {
      cityPreview.prepareSearch();
      if (previewCity(city)) hapticSelection();
      else setLineMessage(null);
    } else setLineMessage(null);
  };
  // Invalidate a deferred tap if its map or visible layers change before native replies.
  useLayoutEffect(() => () => { tapSequence.current += 1; }, [
    mapActive, scheme, mapStyleRevision, settings.showMosques, settings.showBurialGrounds,
    firstRun, opening, mapLessonPending, gpuReady,
  ]);
  const handleMapPress = (event: PressEvent): void => {
    const sequence = ++tapSequence.current;
    // The tap that put the schedule away must not also select a map feature.
    if (dismissedDockTap.current) {
      dismissedDockTap.current = false;
      return;
    }
    // Android confirms a tap after the double-tap interval. The camera can
    // already be at rest when it delivers the tap that stopped a fling.
    if (movingAtTouchStart.current) {
      movingAtTouchStart.current = false;
      return;
    }
    // Some native taps arrive before touch-end. Dismiss before scheduling
    // the renderer query in that order too.
    if (dockExpanded) {
      handleBackgroundPress(event);
      return;
    }
    const map = mapRef.current;
    const cameraSequence = publishSeq.current;
    const layers: string[] = [];
    if (gpuReady && settledZoom.current >= GLYPH_MIN_ZOOM) {
      if (settings.showMosques) layers.push('mosque-symbols');
      if (settings.showBurialGrounds) layers.push('burial-ground-symbols');
    }
    const radius = layers.length ? 14 : 6;
    if (gpuReady && cameraReady && !firstRun && !opening && !mapLessonPending) {
      if (settledZoom.current >= 3) layers.push('label_city');
      if (settledZoom.current >= 7) layers.push('label_town');
    }
    if (!map || !layers.length) {
      handleBackgroundPress(event);
      return;
    }
    const current = () =>
      sequence === tapSequence.current && cameraSequence === publishSeq.current &&
      mapActive && !mapMoving.current && !holding.current && !prayerDockRef.current?.isScrubbing();
    if (!current()) return;

    // A source onPress runs a synchronous renderer query per source inside the
    // native tap recognizer. Return from input first, then query all visible
    // symbols together so hidden labels cannot intercept a tap.
    const [x, y] = event.point;
    requestAnimationFrame(() => {
      if (!current()) return;
      void map.queryRenderedFeatures([[x - radius, y - radius], [x + radius, y + radius]], { layers }).then((hits) => {
        if (!current()) return;
        // GeoJSON results lack a layer ID. Only the mosque source supplies a
        // numeric symbol-sort-key. Its symbols draw above the burial grounds.
        const markers = hits.filter((hit) => typeof hit.properties?.id === 'string' && !hit.properties.class);
        const mosqueHits = markers.filter((hit) => typeof hit.properties?.sort === 'number');
        const mosque = mosqueHits.length ? mosqueForPress(mosqueHits, event.lngLat) : undefined;
        const ground = !mosque && markers.length > mosqueHits.length
          ? burialGroundForPress(markers.filter((hit) => typeof hit.properties?.sort !== 'number'), event.lngLat)
          : undefined;
        const selected = mosque ?? ground;
        if (!selected) {
          const place = placeForLabels(hits, event.lngLat);
          handleBackgroundPress(event, place && namedPlace(place));
          return;
        }
        hapticLight();
        setLineMessage(null);
        pendingCard.current = { place: selected, sequence };
        setSelectedMosque(mosque ?? null);
        setSelectedBurialGround(ground ?? null);
      }, (error: unknown) => {
        if (!current()) return;
        console.warn('[karta] Kunde inte läsa kartans platsmarkeringar', error);
        handleBackgroundPress(event);
      });
    });
  };
  const mapPress = useRef(handleMapPress);
  useLayoutEffect(() => {
    mapPress.current = handleMapPress;
  });
  const onMapPress = useCallback((event: NativeSyntheticEvent<PressEvent>) => mapPress.current(event.nativeEvent), []);

  return (
    <GlassBackdropProvider>
    <SkyChromeProvider value={skyChrome}>
    <View
      style={[styles.container, { backgroundColor: basemapGroundFor(scheme) }]}
      onKeyUpCapture={previewActive ? (e) => {
        if (e.nativeEvent.key === 'Escape' || e.nativeEvent.code === 'Escape') closeCityPreview();
      } : undefined}
      onTouchStartCapture={() => {
        finishLookup();
        movingAtTouchStart.current = mapMoving.current;
        tapSequence.current += 1;
      }}
      // Capture the Map's true rendered viewport so the Skia overlay's projection
      // matches the basemap. On iOS the window dims (useWindowDimensions) can be
      // bigger than the Stack screen's content area — projecting against the wrong
      // viewport size shifts every Skia point off the map.
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (width <= 0 || height <= 0) return;
        setViewportSize((prev) =>
          prev.width === width && prev.height === height ? prev : { ...prev, width, height },
        );
      }}
    >
      {/* Everything the glass chrome should blur — basemap, wash, markers — lives in
          this target; the dock/nav/reset glass below sample it on Android (true
          behind-content blur needs an explicit render source there, unlike iOS). */}
      <GlassBackdropTarget style={StyleSheet.absoluteFill}>
      <View
        collapsable={false}
        style={StyleSheet.absoluteFill}
        onTouchMove={(e) => {
          if (firstRun && !seasonal) setMapTakenOver(true);
          const tap = dockTap.current;
          if (tap && (e.nativeEvent.touches.length !== 1 ||
            Math.hypot(e.nativeEvent.pageX - tap.x, e.nativeEvent.pageY - tap.y) > 10)) {
            dockTap.current = null;
          }
          if (!holding.current) return;
          const { locationX: x, locationY: y, touches } = e.nativeEvent;
          if (touches.length !== 1) {
            finishLookup();
            return;
          }
          pin.set({ x, y });
          // Move the pin with every event. Sample the latest point for the more
          // expensive place and timetable lookup, including where a drag stops.
          if (lookupTimer.current !== null) return;
          lookupTimer.current = setTimeout(() => {
            lookupTimer.current = null;
            const position = pin.get();
            if (!position) return;
            const point = unproject(position.x, position.y, cam.get());
            showPoint(point.lon, point.lat);
          }, 80);
        }}
        onTouchStart={(e) => {
          if (cityPreview.interrupt()) setMoved(!sameFrame(cam.get(), restFrame.current));
          mapTouchActive.current = e.nativeEvent.touches.length === 1;
          dismissedDockTap.current = false;
          dockTap.current = dockExpanded && mapTouchActive.current && !movingAtTouchStart.current
            ? { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, sequence: tapSequence.current }
            : null;
        }}
        onTouchEnd={(e) => {
          const tap = dockTap.current;
          if (tap && tap.sequence === tapSequence.current && !holding.current && !mapMoving.current &&
            Math.hypot(e.nativeEvent.pageX - tap.x, e.nativeEvent.pageY - tap.y) <= 10 &&
            prayerDockRef.current?.collapse()) {
            dismissedDockTap.current = true;
            setSelectedMosque(null);
            setSelectedBurialGround(null);
            setLineMessage(null);
          }
          finishLookup();
        }}
        onTouchCancel={finishLookup}
      >
      <Map
        // SurfaceView (the default) on purpose. ISLAM-SE-2's resize wait is fixed in
        // MapLibre Android 13.7.1's Vulkan SurfaceView (#4705); TextureView made line
        // taps slower in all three emulator runs (2026-11-23) for no measured gain.
        dragPan={!lookup}
        onLongPress={(e) => {
          if (!mapTouchActive.current || !mapActive || !cameraReady || mapLessonPending || holding.current) return;
          const { point: [x, y], lngLat: [lon, lat] } = e.nativeEvent;
          tapSequence.current += 1;
          holding.current = true;
          pin.set({ x, y });
          hapticLight();
          showPoint(lon, lat);
        }}
        ref={mapRef}
        testID="sweden-map"
        style={StyleSheet.absoluteFill}
        mapStyle={mapStyle}
        // No on-map ornaments: the tappable attribution "i" (bottom-right) and the
        // MapLibre wordmark (bottom-left) are both hidden so nothing floats over the
        // wash. OSM/ODbL + OpenFreeMap credit belongs on the Om screen instead.
        attribution={false}
        logo={false}
        compass={false}
        // THE BUG THIS FIXES: a two-finger drag pitches the MapLibre camera and a
        // two-finger twist rotates it — both enabled by default. Neither the Skia overlay
        // nor the RN marker layer can represent a pitched or rotated camera: lib/map/
        // projection.ts is a closed-form north-up Web Mercator (its own header says "no
        // pitch"), so the moment the basemap tilts, the prayer lines keep drawing flat and
        // slide off it — far enough south, on a good two-finger drag, to land in Germany.
        //
        // It also breaks the camera mirror itself. onRegionDidChange derives the viewport
        // centre from `bounds`, and under pitch the visible region is a TRAPEZOID reaching
        // to the horizon, so the bounding box's centre is nowhere near the camera's.
        //
        // Disabling the two gestures is the fix rather than teaching the overlay
        // perspective: this is a north-up map of one country, the compass rose is already
        // off, and a 3D projection would have to be threaded through the wash shader, the
        // contour paths and the marker layer for a view nobody asked for. Zoom gestures
        // stay on — the projection handles zoom exactly.
        touchPitch={false}
        touchRotate={false}
        // Keep camera gestures in sync with Skia on high-refresh displays.
        preferredFramesPerSecond={120}
        onPress={onMapPress}
        onRegionWillChange={onRegionWillChange}
        onRegionIsChanging={onRegionIsChanging}
        onRegionDidChange={onRegionDidChange}
        // Recovery is automatic: MapLibre keeps retrying tiles, so a style that comes
        // back on its own clears the notice without the user doing anything.
        onDidFinishLoadingStyle={() => {
          setMapTrouble((prev) => (prev === 'style' ? null : prev));
          setMapStyleRevision((revision) => revision + 1);
        }}
        // The map's first paint, and the cue that ends the reveal cover below. It is the
        // EARLIEST honest one: onDidFinishLoadingStyle fires while the surface is still
        // MapLibre's pale grey (measured six seconds early on a cold emulator), and
        // onDidFinishRenderingFrame fires for frames that have nothing in them yet.
        // onDidFinishRenderingFrameFully lands within ~10 ms of this, so there is nothing
        // to gain by preferring it.
        onDidFinishRenderingMapFully={noteFullRender}
        // A style that never arrives must not leave the cover up: the notice below needs
        // to be readable, and a map that has given up is better shown as the flat ground
        // it will stay than as a screen still pretending to load.
        onDidFailLoadingMap={() => {
          setMapTrouble((prev) => prev ?? 'style');
          revealMap();
        }}
      >
        <Camera
          ref={cameraRef}
          initialViewState={{
            bounds: SWEDEN_BOUNDS,
            // Always the dock's (shorter) clearance — see fitPadding.
            padding: fitPadding,
          }}
          // The leash, not the framing — see MAX_BOUNDS. The "Visa hela Sverige" chip
          // stays: this bounds how far wrong things can go, it does not replace the way
          // back from a merely-drifted view.
          maxBounds={cameraBounds}
          minZoom={openingCamera ? Math.min(MIN_ZOOM, openingCamera.zoom) : MIN_ZOOM}
        />
        {/* Sweden's mosques as quiet POIs on the basemap — a NATIVE source+layer (not a
            projected RN overlay), so it gets zoom-gating, collision culling and tap
            hit-testing for free. It draws under the wash/lines above, which is right: a
            mosque is a place on the ground, not chrome floating over the sky. Off when
            the user hides it in Inställningar. */}
        {/* The Muslim sections of Swedish cemeteries, drawn like the mosques. Stacked BELOW
            MosqueLayer (lib/map/layer-slots fixes the order, whatever mounts first): MapLibre
            gives the top layer first pick in the collision pass, so where a grave and a
            mosque would overlap, the mosque keeps its place. See BurialGroundLayer. */}
        {gpuReady && settings.showBurialGrounds && (
          <BurialGroundLayer
            styleRevision={mapStyleRevision}
            selectedId={selectedBurialGround?.id ?? null}
          />
        )}
        {gpuReady && settings.showMosques && (
          <MosqueLayer
            styleRevision={mapStyleRevision}
            selectedId={selectedMosque?.id ?? null}
          />
        )}
        <LocationLayer point={mapPoint} showQibla={!seasonal && settings.showQibla && !mapLessonPending} />
      </Map>
      </View>

      {/* The reveal cover. Sits directly ON the basemap and its native location layer,
          beneath the solar field, and hides only the part that isn't ready: the dock and the
          nav are up over calm ground while the basemap's detail resolves. The wash and the
          prayer lines no longer come up before it goes — they wait for the same first full
          render (see `gpuReady`), so they arrive with the map rather than ahead of it. A
          cover over the whole screen would have turned the first seconds into a splash.

          Its colour is the basemap's own LAND (basemapGroundFor), not `paper` or
          `paperSunken`: the cover is standing in for the map's ground, so when it goes
          nothing changes colour and the moment reads as detail arriving rather than as a
          layer being removed.

          `exiting` rather than an opacity spring, because the cover is unmounted for good
          once it goes and Reanimated's exit animation is exactly that shape — and under
          Reduce Motion it simply disappears, which is what the setting asks for. */}
      {!mapPainted && (
        <Animated.View
          testID="map-reveal-cover"
          pointerEvents="none"
          exiting={reduceMotion ? undefined : FadeOut.duration(MAP_REVEAL_MS)}
          style={[StyleSheet.absoluteFill, { backgroundColor: basemapGroundFor(scheme) }]}
        />
      )}

      {/* The custom graphics ride ABOVE the basemap on a Skia canvas: the GPU twilight
          wash + the sweeping prayer lines, projected from the camera shared value so they
          stay glued to the map as it pans/zooms. Gated on `cameraReady` so the overlay
          never paints against the stale seed camera (lat 62.1 / zoom 4) — the basemap's
          actual fit on iOS resolves to a different camera, and that mismatch is what
          shoved every city ~50 mil south on first paint. Gated on `gpuReady` too, so Skia
          starts only once MapLibre has compiled what the first view needs (see there). Also
          gated off while the map lesson is up — its own overlay pair (below) takes over
          instead, so the two never paint the same frame at once. */}
      {cameraReady && solar && (
        <SolarSkiaOverlay
          dayStart={mapDayStart}
          dayLength={mapDayLength}
          nowFraction={appointment ? appointmentFraction : nowFraction}
          geometryNow={fieldNow}
          preview={!!appointment || clock.mode === 'scrub'}
          entranceEnabled={mapPainted && mapActive && !reduceMotion && !trouble}
          camera={cam}
          lines={prayerLines}
          nextKey={appointment?.key ?? nextKey}
          // Do not keep the repeating halo animation running behind another screen or
          // while the app is backgrounded. It resumes when the map is visible again.
          selectionAt={selectedPrayer && fieldNow === selectedPrayer.at ? selectedPrayer.at : undefined}
          imminentKey={mapVisible && !reduceMotion && !selectedPrayer ? imminentKey : null}
          userPoint={mapPoint}
          arrival={arrival}
          polarBoundary={polarBoundary}
          // The opening plate's title is set on the map's top-left corner, and the boundary is
          // a line of latitude across the whole width. Its CAPTION already steps aside for
          // the title (MapMarkersOverlay hides it above `headerBottom`); the line did not, so
          // on the weeks it falls that far north it was ruled straight through »Bönetider i
          // Sverige« with nothing left on screen to say what it was. Same band, same rule.
          boundaryClearAbove={opening ? titleBottom + space.sm : 0}
          mosquePoints={mosquePoints}
        />
      )}

      {/* The prayer pills, above the canvas. (The reader's dot is not here: it is native, in
          LocationLayer, and the wash leaves a hole for it — see WashClearings.) Same
          `cameraReady` gate — no point projecting against a stale camera — and the same
          `gpuReady` one: a pill names a line, so it must not come up before its line does. */}
      {cameraReady && solar && (
        <MapMarkersOverlay
          camera={cam}
          dayStart={mapDayStart}
          dayLength={mapDayLength}
          nowFraction={appointment ? appointmentFraction : nowFraction}
          geometryNow={fieldNow}
          preview={!!appointment || clock.mode === 'scrub'}
          cityPoint={firstRun ? mapPoint : undefined}
          caption={example ? `${example.date} · ${formatTime(new Date(mapNow))}` : appointment ? `Förhandsvy · ${mapDayStart === clock.todayStart ? 'i dag' : 'i morgon'} ${formatTime(new Date(mapNow))}` : offerPreview ? 'Nu' : undefined}
          labels={appointment ? solar.labels.filter(l => l.prayer === appointment.key) : solar.labels}
          lines={prayerLines}
          headerBottom={headerBottom}
          topInset={seasonal ? titleBottom + 10 : insets.top + navLaneTop + 64}
          dockTravel={firstRun || mapLessonPending ? undefined : dockTravel}
          bottomInset={(firstRun ? readingHeight + insets.bottom : collapsedDock) + 24}
          nextKey={appointment?.key ?? nextKey}
          polarBoundary={introMeasured && !placeCardOpen ? polarBoundary : null}
        />
      )}

      {/* The map lesson's own overlay pair — same components, independent props, driven
          by demoFrame's curated months instead of the live clock. Deliberately a SEPARATE
          instance rather than a prop-swap on the live one above: this is the one landing
          in the app's whole lifetime where the map explains itself, and keeping it from
          ever touching the live overlay's prop computation is worth the second Skia
          canvas for the few seconds this is on screen. Same `cameraReady` gate as the
          live pair above and for the same reason — `cam` still holds the stale seed
          camera until the first settled region event lands — and the same `gpuReady`. */}
      {cameraReady && gpuReady && mapLessonPending && lessonFrame && (
        <>
          <SolarSkiaOverlay
            dayStart={lessonFrame.dayStart}
            dayLength={lessonFrame.dayLength}
            nowFraction={lessonFraction}
            geometryNow={lessonFrame.instant}
            entranceEnabled={false}
            camera={cam}
            lines={lessonFrame.lines}
            nextKey={null}
            imminentKey={null}
            userPoint={mapPoint}
            arrival={null}
            polarBoundary={lessonFrame.polarBoundary}
            mosquePoints={mosquePoints}
          />
          <MapMarkersOverlay
            camera={cam}
            dayStart={lessonFrame.dayStart}
            dayLength={lessonFrame.dayLength}
            nowFraction={lessonFraction}
            geometryNow={lessonFrame.instant}
            labels={lessonFrame.labels}
            lines={lessonFrame.lines}
            headerBottom={headerBottom}
            topInset={seasonal ? titleBottom + 10 : insets.top + navLaneTop + 64}
            bottomInset={dockSlotBottom + 24}
            nextKey={null}
            polarBoundary={lessonFrame.polarBoundary}
          />
        </>
      )}
      <View pointerEvents="none" style={styles.lookupPinFrame}>
        <Animated.View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.lookupPin, pinStyle]}
        >
          <Icon name="place" size={24} color={colors.accent} />
        </Animated.View>
        {cityPin && (
          <Animated.View
            entering={reduceCityMotion ? undefined : FadeIn.duration(motion.fast)}
            exiting={reduceCityMotion ? undefined : FadeOut.duration(motion.fast)}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[styles.lookupPin, cityPinStyle]}
          >
            <Icon name="place" size={24} color={colors.accent} />
          </Animated.View>
        )}
      </View>
      {cityPin && (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          entering={reduceCityMotion ? undefined : FadeIn.duration(motion.fast)}
          exiting={reduceCityMotion ? undefined : FadeOut.duration(motion.fast)}
          style={styles.lookupPinFrame}
        >
          <FirstCityLabel camera={cam} point={lonLatOf(cityPin)} name={cityPin.name} />
        </Animated.View>
      )}
      </GlassBackdropTarget>
      {firstRun && cameraReady && <FirstCityLabel camera={cam} point={mapPoint} name={seasonal ? 'Stockholm' : placeLabel} />}
      {seasonal ? <Dawn winter={month === 11} reduced={reduceMotion} top={insets.top} onBottom={setTitleBottom} /> : opening && <FirstMapTitle top={insets.top + 8} onBottom={setTitleBottom} />}
      {opening && appointment && animatePass && <View style={{ position: 'absolute', right: space.lg,
        bottom: readingHeight + 6, backgroundColor: colors.cardGlass, paddingHorizontal: space.sm, borderRadius: radius.round }}>
        <FirstRunButton label="Spela upp igen" icon="replay" onPress={() => setPlayback(n => n + 1)} /></View>}

      {/* The one bottom surface: normally next prayer + day scrubber, expandable to the
          full schedule — but for the one landing right after onboarding, the map lesson
          takes this slot instead. Mutually exclusive, so there is never a moment where
          both compete for the same strip of screen. */}
      {firstRun ? (
        <FirstReading key={replaying ? "replay" : "first"} guided story={seasonal ? {
            month, examples, place: source === 'default' ? undefined : placeLabel, line: prayerLines.length > 0 && !trouble && mapPainted,
            select: value => { if (month !== value) { hapticSelection(); setMonth(value); } },
          } : undefined} onStoryEnd={() => setStoryClosed(true)} opening={opening} active={mapActive} clock={clock} next={next} times={userTimes} tomorrow={tomorrowTimes.fajr}
          onHeight={setReadingHeight} onModalChange={setFirstRunModalOpen} onLive={() => { setMapTakenOver(true); clock.reset(); }} onRead={() => { setKeepReading(true); setOpenedSchedule(true); setMapTakenOver(false); }}
          // The camera stays on the reader's place; `moved` offers the way back to Sweden.
          onDismiss={() => { setKeepReading(false); setFinishedReading(true); setMoved(true); clock.reset(); }} />
      ) : mapLessonPending && lesson && lessonCaption ? (
        <MapLessonCard
          fact={lesson.fact}
          monthLabel={lessonCaption.monthLabel}
          timeLabel={lessonCaption.timeLabel}
          index={lessonIndex}
          total={MAP_LESSON_EXAMPLES.length}
          atStart={lessonIndex === 0}
          atEnd={lessonIndex === MAP_LESSON_EXAMPLES.length - 1}
          onPrev={() => setLessonIndex((i) => Math.max(0, i - 1))}
          onNext={() => setLessonIndex((i) => Math.min(MAP_LESSON_EXAMPLES.length - 1, i + 1))}
          onDismiss={dismissLesson}
          // THE BUG THIS FIXES: this used to pass collapsedDock + DOCK_MARGIN — the
          // offset things floating ABOVE the dock use (MosqueCard). MapLessonCard
          // REPLACES the dock in the same slot instead, so it needs the dock's OWN
          // anchor (see PrayerDock's shadowWrap style) or it floats with a ~180dp gap
          // of bare map showing beneath it, for no reason.
          bottom={insets.bottom + DOCK_FLOAT}
        />
      ) : (
        <PrayerDock
          onWidget={setWidgetOpenedAt}
          ref={prayerDockRef}
          dockTravel={dockTravel}
          onExpandedChange={setDockExpanded}
          calendarRequested={calendar === 'open'}
          onCalendarClose={() => router.setParams({ calendar: undefined })}
          clock={clock}
          onPrayer={selectPrayer}
          onStepPrayer={stepPrayer}
          times={dockTimes}
          forecast={localWeather}
          marks={marks}
          next={dockNext}
          summary={summary}
          locationLabel={previewPlace ? placeTitle(previewPlace) : placeLabel}
          locationIsCached={!previewPlace && locationIsCached}
          onReturnToLive={returnToLive}
          locationIsFallback={!previewPlace && locationIsFallback}
          previewingPlace={!!previewPlace}
          cityTransitionKey={cityPreview.hasPreviewed
            ? cityPreview.shown ? `${cityPreview.shown.longitude},${cityPreview.shown.latitude}` : 'home'
            : undefined}
          reduceCityMotion={reduceCityMotion}
          settings={settings}
          // Introduce the schedule once after onboarding; let the reader close it.
          // Ordinary launches and permission reminders leave the dock collapsed.
          revealSchedule={introduceDock}
        />
      )}

      {widgetOpenedAt !== null && <WidgetGuide now={widgetOpenedAt} onClose={() => setWidgetOpenedAt(null)} />}

      {/* Mosque detail card — floats just above the collapsed dock when a mosque POI is
          tapped. Gated on showMosques too, so hiding the layer also dismisses any open
          card. Sits after the dock so it layers above if they ever meet. */}
      {settings.showMosques && selectedMosque && (
        <MosqueCard
          // Keyed by mosque: tapping another one swaps the card with its own exit and entry
          // (a cross-fade), instead of rewriting the text of the card already on screen.
          key={selectedMosque.id}
          mosque={selectedMosque}
          userCoords={coords}
          // dockSlotBottom, not collapsedDock: on the rare chance a mosque is tapped
          // while the map lesson is still up (its pins are zoom-gated, but map gestures
          // aren't blocked during the lesson), this floats above whichever of the two
          // bottom surfaces is actually showing instead of assuming it's always the dock.
          bottom={dockSlotBottom + DOCK_MARGIN}
          onLayout={revealPlace}
          onClose={() => setSelectedMosque(null)}
        />
      )}

      {/* Burial-ground card — the mosque card's slot and rules. Never shown alongside it:
          Opening either card closes the other. */}
      {settings.showBurialGrounds && selectedBurialGround && (
        <BurialGroundCard
          key={selectedBurialGround.id}
          ground={selectedBurialGround}
          userCoords={coords}
          bottom={dockSlotBottom + DOCK_MARGIN}
          onLayout={revealPlace}
          onClose={() => setSelectedBurialGround(null)}
        />
      )}

      {/* Floating navigation: a live qibla compass (left) and the settings cog (right),
          each opening its screen as a sheet over the map. `active` (the screen's focus)
          gates the compass's heading subscription so the magnetometer pauses when a
          sheet is up or the app is backgrounded. */}
      {/* The disc beside the cog: reset while the map is off home; for a reader whose
          position lies outside the Sweden view (abroad), a way to their dot, which home
          cannot show; otherwise nothing. See MapAction. */}
      {!opening && <MapNav
        weather={conditions}
        // Väder opens on what the map is showing: the looked-up town, and the prayer the
        // clock is parked on.
        weatherHref={{ pathname: '/vader', params: {
          ...(previewPlace && {
            lat: String(previewPlace.latitude), lon: String(previewPlace.longitude), plats: placeTitle(previewPlace),
          }),
          ...(selectedPrayer && { at: String(selectedPrayer.at) }),
        } }}
        onLookup={mapLessonPending || firstRun ? undefined : () => {
          cityPreview.prepareSearch();
          setSearch({ selected: cityPreview.destination, result: null });
        }}
        active={mapVisible}
        gpuReady={gpuReady}
        action={
          previewActive
            ? undefined
            : moved
            ? {
                kind: 'reset',
                // No haptic on reset or locate: both fly the camera, and moving the map is
                // navigation — the flight is the feedback (lib/haptics policy).
                onPress: () => {
                  setLineMessage(null);
                  // Both moves take their time from the distance they cover
                  // (lib/map/camera-travel): a nudge back is quick, the long way home takes as
                  // long as the flight out, and the same journey lasts the same both ways.
                  resetPending.current = true;
                  const home = initialFrame.current;
                  cameraRef.current?.fitBounds(SWEDEN_BOUNDS, {
                    padding: fitPadding,
                    duration: reduceMotion ? 0 : home ? cameraTravelMs(cam.get(), home) : TRAVEL_MAX_MS,
                  });
                },
              }
            : readerAbroad
              ? {
                  kind: 'locate',
                  onPress: () => {
                    setLineMessage(null);
                    // Mark this before flying so the settled event cannot adopt the close-up
                    // as home.
                    setMoved(true);
                    const target = { lon: userPoint[0], lat: userPoint[1], zoom: LOCATE_ZOOM };
                    cameraRef.current?.flyTo({
                      center: userPoint,
                      zoom: LOCATE_ZOOM,
                      duration: reduceMotion ? 0 : cameraTravelMs(cam.get(), target),
                    });
                  },
                }
              : undefined
        }
      />}
      {cityPreview.destination && <CityPreviewStatus
        name={placeTitle(cityPreview.destination)}
        arriving={!cityPin}
        comparison={comparison}
        fajr={Number.isFinite(dockTimes.fajr.getTime()) ? formatTime(dockTimes.fajr) : 'kan inte beräknas'}
        top={hintTop}
        reduceMotion={reduceCityMotion}
        onClose={closeCityPreview}
      />}
      {!previewActive && lineMessage && <MapLineToast key={lineMessage.id} message={lineMessage.text}
        top={hintTop} onDismiss={dismissLineMessage} />}

      {/* The map's soft asks — at most ONE per launch, chosen by pickOffer above. Each
          appears only after the schedule reveal has settled and only while its OS
          permission is still undetermined; their buttons are the only things in the app
          that fire the system dialogs, so dismissing either leaves that single lifetime
          prompt unspent. Rendered here, OUTSIDE GlassBackdropTarget (which closed above)
          — a glass surface inside the target would sample itself instead of the map. They
          sit below the nav row and below the Återställ chip's lane, colliding with
          neither, and share one `top` so the two cards are visually interchangeable. */}
      {!previewActive && phase === 'hint-location' && (
        <LocationHint top={hintTop} onClose={() => setPhase('done')} />
      )}

      {!previewActive && phase === 'hint-notifications' && (
        <NotificationHint
          top={hintTop}
          onEnable={() => {
            update((prev) => ({ notifications: { ...prev.notifications, enabled: true } }));
            void analytics.track(ANALYTICS_EVENTS.REMINDERS_TOGGLED, { enabled: true, source: 'map_card' });
          }}
          onClose={() => setPhase('done')}
        />
      )}

      {/* The basemap could not be drawn — no network for its tiles, or (rarely) a style that
          would not load. Deliberately a NOTICE, not a card with a retry
          button: MapLibre already retries on its own, and there is nothing useful for a
          tap to do that waiting doesn't. It says which half is broken — the map, not the
          times — so a user staring at a blank screen behind correct prayer lines knows
          the app is still telling the truth. Clears itself when the style arrives.
          Rendered outside GlassBackdropTarget, like the hint cards, so the glass samples
          the map rather than itself; `pointerEvents="none"` keeps the map draggable
          underneath. Sits below the reset chip's row so the two never collide. */}
      {trouble != null && (
        // Arrives and leaves the way the hint cards below it do, instead of cutting in over
        // the map and out again when the style recovers.
        <Animated.View
          entering={reduceMotion ? undefined : FadeInUp.duration(motion.base)}
          exiting={reduceMotion ? undefined : FadeOutUp.duration(motion.fast)}
          style={[styles.mapErrorWrap, { top: noticeTop }]}
          pointerEvents="none"
          // Reports the notice's real height so a hint card below it can clear it; the
          // copy wraps to two lines on narrow screens, so a constant would be a guess.
          onLayout={(e) => {
            const { height } = e.nativeEvent.layout;
            setNoticeHeight((prev) => (Math.abs(prev - height) < 1 ? prev : height));
          }}
        >
          {/* Sky-tinted like every other card on the map (see skyChrome above) — the
              palette's `cardGlass` is the noon card, and an outage can happen at dusk. */}
          <GlassSurface style={styles.mapErrorNotice} borderRadius={radius.lg} tint={skyChrome.cardGlass}>
            <Icon
              name={trouble === 'offline' ? 'offline' : 'errorOutline'}
              size={16}
              color={colors.inkMuted}
            />
            <Text style={[styles.mapErrorText, { color: colors.inkMuted }]}>
              {trouble === 'offline'
                ? 'Ingen internetanslutning. Kartan fylls i när du är uppkopplad igen. Bönetiderna stämmer ändå.'
                : trouble === 'network'
                  ? 'Ingen anslutning till kartan. Bönetiderna stämmer ändå.'
                  : 'Kartan kunde inte laddas. Bönetiderna stämmer ändå.'}
            </Text>
          </GlassSurface>
        </Animated.View>
      )}

      {/* Status-bar glyphs track the APP's active scheme (useActiveScheme), not the OS,
          so a user who locks the app to "Mörkt" while the phone is in light mode still
          gets light glyphs over the dark basemap — instead of "auto"'s dark glyphs
          dissolving against navy. Same the other way round. */}
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} animated />
    </View>
    </SkyChromeProvider>
    </GlassBackdropProvider>
  );
}

const styles = StyleSheet.create({
  lookupPinFrame: { ...StyleSheet.absoluteFill, direction: 'ltr' },
  lookupPin: { position: 'absolute', top: 0, start: 0 },
  // `backgroundColor` is set inline from the basemap palette so the first frame
  // during a MapLibre style hot-swap is the same family as either basemap (warm parchment
  // sunken in light, deep navy sunken in dark) — no jarring colour pop on a theme flip.
  container: { flex: 1 },
  mapErrorWrap: { position: 'absolute', left: space.lg, right: space.lg, alignItems: 'center' },
  // No ring, muted ink: this is a statement, not a control. Deliberately quieter than
  // the reset chip so it never competes with a real button for the same glance.
  mapErrorNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  mapErrorText: { ...type.caption, flexShrink: 1 },
});

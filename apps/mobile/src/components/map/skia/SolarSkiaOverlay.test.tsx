// The Skia field layer, rendered directly rather than through the map screen — so the two
// branches that only appear on certain DATES or certain SETTINGS can be exercised on any
// day, from any state, without driving MapLibre.
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, render } from '@testing-library/react-native';

import * as reanimated from 'react-native-reanimated';
import * as Sentry from '@sentry/react-native';
import { Fill, Group, Path, Shader, Skia } from 'react-native-skia';
import { atZoom, DUST_RADIUS_STOPS } from '@/lib/map/dust';
import * as lineGeometry from '@/lib/map/line-geometry';
import { type Camera, project } from '@/lib/map/projection';
import { PRAYER_STROKES, prayerColorFor } from '@/lib/solar/palette';
import * as theme from '@/theme/useColors';
import { canvasColor } from '@/theme/wide-color';
import * as renderClock from '@/lib/map/useSolarRenderNow';
import * as visibility from '@/lib/map/visible-line';
import { nextFrame } from '@/test-utils/animated';
import { allOfType, allRendered } from '@/test-utils/rendered';
import { SolarSkiaOverlay } from './SolarSkiaOverlay';

// Reanimated is REAL in this suite, as everywhere (jest.resolver.js). Four of its exports
// are wrapped so a test can see how the overlay used them — which worklets it derived, which
// animations it started — or stand in for one (Reduce Motion, a reaction's trigger). Each
// wrapper calls straight through to the library unless a test says otherwise; the module's
// own exports are sealed, so they cannot be spied on in place.
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual<typeof import('react-native-reanimated')>('react-native-reanimated');
  return {
    ...actual,
    __esModule: true,
    default: actual.default,
    useDerivedValue: jest.fn(actual.useDerivedValue),
    useAnimatedReaction: jest.fn(actual.useAnimatedReaction),
    useReducedMotion: jest.fn(actual.useReducedMotion),
    withTiming: jest.fn(actual.withTiming),
  };
});
const library = jest.requireActual<typeof import('react-native-reanimated')>('react-native-reanimated');
const wrapped = {
  useDerivedValue: jest.mocked(reanimated.useDerivedValue),
  useAnimatedReaction: jest.mocked(reanimated.useAnimatedReaction),
  useReducedMotion: jest.mocked(reanimated.useReducedMotion),
  withTiming: jest.mocked(reanimated.withTiming),
};

const CAMERA = { lon: 17.4, lat: 62.1, zoom: 4.5, width: 390, height: 780 } satisfies Camera;
const STOCKHOLM: [number, number] = [18.0686, 59.3293];
const DAY_START = Date.UTC(2026, 7, 2, 22, 0, 0); // a Stockholm midnight, high summer
const DAY_MS = 24 * 60 * 60 * 1000;

// A shared value as the overlay's worklets read it: through get(), the React Compiler-safe
// accessor the app uses everywhere since the SDK 58 sweep. Kept readable as `.value` too, the
// shape the reanimated mock in jest.setup.js gives every useSharedValue — so the derived paths
// below really are built.
const shared = <T,>(value: T) => ({ value, get: () => value, set: () => {} }) as never;

function overlay(overrides: Partial<Parameters<typeof SolarSkiaOverlay>[0]> = {}) {
  return (
    <SolarSkiaOverlay
      dayStart={DAY_START}
      dayLength={DAY_MS}
      nowFraction={shared(0.5)}
      geometryNow={DAY_START + DAY_MS / 2}
      camera={shared(CAMERA)}
      lines={[]}
      nextKey={null}
      imminentKey={null}
      userPoint={STOCKHOLM}
      arrival={null}
      polarBoundary={null}
      {...overrides}
    />
  );
}

function renderOverlay(overrides: Partial<Parameters<typeof SolarSkiaOverlay>[0]> = {}) {
  return render(overlay(overrides));
}

// THE regression this exists to prevent, and it is a seasonal one: polarBoundaryFor
// returns null through the summer half of the year and a real boundary from roughly
// mid-November, so the boundary branch below is simply never reached by a suite run in
// August. It reaches for Skia's `vec` inline in its JSX — which was missing from the
// jest mock — meaning the map screens would have passed all summer and thrown
// "vec is not a function" in December. Rendering the branch explicitly makes the suite's
// coverage of it independent of the date it happens to run on.
describe('the polar boundary line', () => {
  it('builds on a polar-night date', async () => {
    await expect(
      renderOverlay({ polarBoundary: { lat: 67.41, kind: 'polar-night' } }),
    ).resolves.toBeDefined();
  });

  it('builds on a midnight-sun date', async () => {
    await expect(
      renderOverlay({ polarBoundary: { lat: 66.56, kind: 'midnight-sun' } }),
    ).resolves.toBeDefined();
  });
});


afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  // Back to the library itself, with the call records cleared.
  wrapped.useDerivedValue.mockReset().mockImplementation(library.useDerivedValue);
  wrapped.useAnimatedReaction.mockReset().mockImplementation(library.useAnimatedReaction);
  wrapped.useReducedMotion.mockReset().mockImplementation(library.useReducedMotion);
  wrapped.withTiming.mockReset().mockImplementation(library.withTiming);
});

it('updates palette uniforms without recompiling the twilight effect on a theme flip', async () => {
  jest.useFakeTimers();
  const scheme = jest.spyOn(theme, 'useActiveScheme').mockReturnValue('light');
  const effect = {} as ReturnType<typeof Skia.RuntimeEffect.Make>;
  const compile = jest.spyOn(Skia.RuntimeEffect, 'Make').mockReturnValue(effect);
  const view = await renderOverlay();
  const wash = () => allOfType(Shader).find((node) => node.props.source === effect);
  const light = wash()?.props.uniforms.value.C_DUSK;

  scheme.mockReturnValue('dark');
  await view.rerender(overlay());
  // The uniforms are a derived value: the new palette reaches them on the next frame.
  await nextFrame();
  const shader = wash();

  expect(light).toBeDefined();
  expect(shader?.props.uniforms.value.C_DUSK).not.toEqual(light);
  expect(shader?.props.source).toBe(effect);
  expect(compile).toHaveBeenCalledTimes(1);
});

it('keeps the prayer lines when shader compilation fails', async () => {
  // The native Skia factory throws for an invalid effect (since react-native-skia 3.14 a
  // named SkSLCompilationError, and the type says so). Uncaught, that render error took
  // down the whole map; the overlay must fall back to plain strokes and report it.
  jest.spyOn(Skia.RuntimeEffect, 'Make').mockImplementation(() => {
    throw new Error('Error in sksl');
  });
  const report = jest.spyOn(Sentry, 'captureException');
  await renderOverlay({ lines: LINE });
  expect(report).toHaveBeenCalledWith(new Error('Map twilight shader failed to compile'));
  expect(strokes()).toHaveLength(4);
});

const LINE = [{ prayer: 'dhuhr' as const, polylines: [[[18, 59], [19, 60]]] as [number, number][][] }];
const strokes = () => allOfType(Path).filter((node) => node.props.path && node.props.strokeJoin === 'round');
/** A prop that may be animated, as it stands. */
const now = (value: unknown): number => typeof value === 'number' ? value : (value as { value: number }).value;
const width = (node: ReturnType<typeof strokes>[number]) => now(node.props.strokeWidth);

it('only starts a repeating halo when the imminent line has geometry', async () => {
  const props = { nextKey: 'dhuhr', imminentKey: 'dhuhr' } as const;
  const pulses = () => wrapped.withTiming.mock.calls.filter(([, config]) => config?.duration === 2100);
  const view = await renderOverlay(props);
  expect(pulses()).toHaveLength(0);
  await view.rerender(overlay({ ...props, lines: LINE }));
  expect(pulses()).toHaveLength(2);
});

it('breathes in steps the screen can show, not in every frame', async () => {
  // Each new value redraws the whole canvas, wash shader included, for the last ten minutes
  // before every prayer. The breath itself must stay whole: same floor, same height.
  jest.useFakeTimers();
  jest.spyOn(theme, 'useActiveScheme').mockReturnValue('light');
  await renderOverlay({ lines: LINE, nextKey: 'dhuhr', imminentKey: 'dhuhr' });
  const halo = strokes().find((node) => node.props.strokeWidth === 17)!.props.opacity as { value: number };
  const seen: number[] = [halo.value];
  for (let ms = 0; ms < 4200; ms += 16) {
    await act(async () => { jest.advanceTimersByTime(16); });
    if (halo.value !== seen.at(-1)) seen.push(halo.value);
  }
  const { nextGlow, pulse } = PRAYER_STROKES.light;
  expect(Math.min(...seen)).toBeCloseTo(nextGlow, 2);
  expect(Math.max(...seen)).toBeCloseTo(nextGlow + pulse, 2);
  expect(seen.length).toBeLessThanOrEqual(33);
});

it.each(['light', 'dark'] as const)('keeps the %s edge under the ink and reserves the wake and the glow for the next prayer', async (scheme) => {
  jest.useFakeTimers();
  jest.spyOn(theme, 'useActiveScheme').mockReturnValue(scheme);
  const props = { lines: LINE, preview: true };
  const view = await renderOverlay(props);
  const color = canvasColor(prayerColorFor('dhuhr', scheme));
  const { edge, edgeOpacity } = PRAYER_STROKES[scheme];
  const colors = () => strokes().map((node) => node.props.color);
  expect(colors()).toEqual([edge, edge, edge, color]);
  // Narrower and stronger towards the core, and together no stronger than the edge is meant to be.
  const steps = strokes().slice(0, 3).map((node) => node.props);
  expect(steps.map((step) => now(step.strokeWidth))).toEqual(steps.map((step) => now(step.strokeWidth)).sort((a, b) => b - a));
  expect(steps.map((step) => step.opacity)).toEqual(steps.map((step) => step.opacity).sort((a, b) => a - b));
  expect(1 - steps.reduce((through, step) => through * (1 - step.opacity), 1)).toBeLessThanOrEqual(edgeOpacity);
  await view.rerender(overlay({ ...props, nextKey: 'dhuhr' }));
  expect(colors()).toEqual([color, color, edge, edge, edge, color]);
  // The light rises on it, and is not switched on.
  expect(now(strokes()[0]!.props.opacity)).toBeLessThan(0.02);
  await act(async () => { jest.advanceTimersByTime(700); });
  // The wake lies east of the line, on the ground it has already crossed.
  expect(now(strokes()[0]!.props.opacity)).toBeCloseTo(PRAYER_STROKES[scheme].wake, 6);
  expect(width(strokes()[5]!)).toBeCloseTo(3.4, 6);
  // And leaves it the same way, the line itself staying where it is.
  await view.rerender(overlay(props));
  expect(width(strokes().at(-1)!)).toBeGreaterThan(3.3);
  await act(async () => { jest.advanceTimersByTime(700); });
  expect(width(strokes().at(-1)!)).toBeCloseTo(2, 6);
  await view.rerender(overlay(props));
  expect(colors()).toEqual([edge, edge, edge, color]);
});

describe('direct scrubbing contours', () => {
  it('only builds geometry for the contour that moves as the reader scrubs', async () => {
    // Each new clock instant used to recreate five empty paths alongside the one
    // visible line. Keep those slots idle while following the moving contour.
    const build = jest.spyOn(lineGeometry, 'lineGeometry');
    const props = { preview: true, camera: shared(CAMERA), nowFraction: shared(0.5) };
    const start = DAY_START + DAY_MS / 2;
    const view = await renderOverlay({ ...props, lines: LINE, geometryNow: start });
    for (const step of [1, 2]) {
      build.mockClear();
      const polylines: [number, number][][] = [[[18 - step, 59], [19 - step, 60]]];
      const lines = [{ prayer: 'dhuhr' as const, polylines }];
      const geometryNow = start + step * 60_000;
      await view.rerender(overlay({ ...props, lines, geometryNow }));
      expect(strokes()).toHaveLength(4);
      expect(build).toHaveBeenCalledWith(polylines, geometryNow);
      const emptyContourBuilds = build.mock.calls.filter(([points]) => points.length === 0);
      expect(emptyContourBuilds).toHaveLength(0);
    }
  });

  it('shows the complete new line immediately and removes it when its time passes', async () => {
    const view = await renderOverlay({ preview: true });
    await view.rerender(overlay({ preview: true, lines: LINE }));
    expect(strokes()).toHaveLength(4); // three of edge + core, no decorative comet pass
    for (const node of strokes()) expect(node.props.end).toBe(1);
    await view.rerender(overlay({ preview: true, lines: [] }));
    expect(strokes()).toHaveLength(0);
    await view.rerender(overlay({ preview: true, lines: LINE }));
    expect(strokes()).toHaveLength(4);
    for (const node of strokes()) expect(node.props.end).toBe(1);
  });

  it.each([true, false].flatMap((preview) => [4.5, 14].map((zoom) => [preview, zoom] as const)))('uses exact preview geometry but preserves live drift (preview=%s, zoom=%s)', async (preview, zoom) => {
    const points: number[][] = [];
    jest.spyOn(Skia, 'Matrix').mockImplementation(() => {
      const matrix = {
        tx: 0, ty: 0,
        translate: (x: number, y: number) => { matrix.tx = x; matrix.ty = y; return matrix; },
        scale: () => matrix,
      };
      return matrix as never;
    });
    jest.spyOn(Skia.PathBuilder, 'Make').mockImplementation(() => {
      const builder = {
        moveTo: (x: number, y: number) => { points.push([x, y]); return builder; },
        lineTo: () => builder,
        addPath: (_path: unknown, matrix: { tx: number; ty: number }) => {
          points.push([matrix.tx, matrix.ty]); return builder;
        },
        detach: () => ({}),
      };
      return builder as never;
    });
    // Close in, the camera sits on the line: the precision fallback culls a line that is
    // wholly offscreen, and this test is about where a DRAWN vertex lands.
    const camera = zoom < 9 ? { ...CAMERA, zoom } : { ...CAMERA, lon: 18, lat: 59, zoom };
    await renderOverlay({ preview, camera: shared(camera), lines: LINE, geometryNow: DAY_START + DAY_MS / 2 - 45_000 });
    const exact = project(18, 59, camera);
    const expectedX = exact.x - (preview ? 0 : 512 * 2 ** camera.zoom * 45_000 / DAY_MS);
    expect(points.length).toBeGreaterThan(0);
    if (!preview && zoom < 9) {
      // The live drawing clock may lag by at most 0.05 screen pixels.
      expect(Math.abs((points.at(-1)?.[0] ?? Infinity) - expectedX)).toBeLessThan(0.05);
    } else {
      expect(points.at(-1)?.[0]).toBeCloseTo(expectedX, 6);
    }
    expect(points.at(-1)?.[1]).toBeCloseTo(exact.y, 6);
  });
});

describe('upcoming prayer entrance', () => {
  const twoLines = [...LINE, { ...LINE[0]!, prayer: 'asr' as const }];
  it('arms only the upcoming prayer; other lines are complete on their first frame', async () => {
    // The clock is held, so this reads the FIRST frame and not one a few milliseconds in.
    jest.useFakeTimers();
    await renderOverlay({ lines: twoLines, nextKey: 'dhuhr' });
    const cores = strokes().filter((node) => width(node) === 2 || width(node) === 3.4);
    expect(cores).toHaveLength(2);
    expect(cores.find((node) => width(node) === 3.4)?.props.end.value).toBe(0);
    expect(cores.find((node) => width(node) === 2)?.props.end.value).toBe(1);
  });

  // ʿIshāʾ's line is often on the map already when Maghrib hands over to it. It used to vanish
  // in that frame, and be drawn again from the north a moment later.
  it('keeps a line where it stood when it becomes the next one, and draws in only its light', async () => {
    jest.useFakeTimers();
    const view = await renderOverlay({ lines: LINE });
    await view.rerender(overlay({ lines: LINE, nextKey: 'dhuhr' }));
    await act(async () => { jest.advanceTimersByTime(48); });
    const [wake, glow, ...line] = strokes();
    expect(now(wake!.props.end)).toBeLessThan(0.1);
    expect(now(glow!.props.end)).toBeLessThan(0.1);
    expect(line).toHaveLength(4);
    for (const node of line) expect(now(node.props.end)).toBe(1);
  });

  /** Every derived value of an overlay with the next line at `lon`, run once more: how often its
   *  vertices were scanned, and whether the scan also read the drawing clock. */
  async function scansAt(lon: number) {
    const get = jest.fn(() => DAY_START + DAY_MS / 2);
    jest.spyOn(renderClock, 'useSolarRenderNow').mockReturnValue({ get } as never);
    const derived = wrapped.useDerivedValue;
    const scan = jest.spyOn(visibility, 'visibleLineRange');
    derived.mockClear();
    await renderOverlay({ lines: LINE, nextKey: 'dhuhr', camera: shared({ ...CAMERA, lon }) });
    const scans: { range: unknown; clockRead: boolean }[] = [];
    for (const [update] of derived.mock.calls) {
      scan.mockClear();
      get.mockClear();
      update();
      if (scan.mock.calls.length) scans.push({ range: scan.mock.results[0]?.value, clockRead: get.mock.calls.length > 0 });
    }
    return scans;
  }

  it('checks a contour on screen without subscribing its vertex scan to the drawing clock', async () => {
    expect(await scansAt(CAMERA.lon)).toEqual([{ range: expect.anything(), clockRead: false }]);
  });

  it('answers for an offscreen contour without looking at a single vertex', async () => {
    expect(await scansAt(-100)).toEqual([]);
  });

  /** The overlay's reactions, run by hand: each with what it saw the time before, as the
   *  library hands it over. `wait` first lets the canvas have its moment to draw. */
  function reactionsByHand() {
    const seen = new Map<number, unknown>();
    let slot = 0;
    const pending: (() => void)[] = [];
    wrapped.useAnimatedReaction.mockImplementation((prepare, react) => {
      const id = slot++;
      pending.push(() => {
        const now = prepare();
        react(now, (seen.get(id) ?? null) as never);
        seen.set(id, now);
      });
    });
    return {
      async settle(wait = 400) {
        slot = 0;
        await act(async () => { jest.advanceTimersByTime(wait); });
        const current = pending.splice(0);
        await act(() => { current.forEach((run) => run()); });
        pending.length = 0;
      },
      rendering() { slot = 0; pending.length = 0; },
    };
  }
  const sweeps = (ms: number) => wrapped.withTiming.mock.calls.filter(([to, config]) => to === 1 && config?.duration === ms);

  it('plays a visible entrance once across blur and refocus', async () => {
    jest.useFakeTimers();
    const reactions = reactionsByHand();
    const props = { lines: LINE, nextKey: 'dhuhr' as const };
    const view = await renderOverlay(props);
    await reactions.settle();
    expect(sweeps(950)).toHaveLength(1);
    reactions.rendering();
    await view.rerender(overlay({ ...props, entranceEnabled: false }));
    await reactions.settle();
    reactions.rendering();
    await view.rerender(overlay(props));
    await reactions.settle();
    expect(sweeps(950)).toHaveLength(1);
  });

  // The canvas mounts after the map has painted and compiles its shader before it draws.
  // The sweep used to start at mount and was over before the first frame: the line popped in.
  it('holds the sweep until the canvas has had time to draw', async () => {
    jest.useFakeTimers();
    const reactions = reactionsByHand();
    const props = { lines: LINE, nextKey: 'dhuhr' as const };
    const view = await renderOverlay(props);
    await reactions.settle(0);
    expect(sweeps(950)).toHaveLength(0);
    const core = strokes().find((node) => width(node) === 3.4);
    expect(core?.props.end.value).toBe(0);
    reactions.rendering();
    await view.rerender(overlay(props));
    await reactions.settle();
    expect(sweeps(950)).toHaveLength(1);
  });

  describe('with the camera leaning in', () => {
    const lean = (id: number, ms: number, ago = 0) =>
      ({ id, at: Date.now() - ago, ms, camera: { ...CAMERA, zoom: CAMERA.zoom + 1 } });

    it('takes the time the camera has left when the map opens mid-move', async () => {
      jest.useFakeTimers();
      const reactions = reactionsByHand();
      await renderOverlay({ lines: LINE, nextKey: 'dhuhr', leanSweep: shared(lean(1, 2400, -400)) });
      // Issued 400 ms from now on the held clock, so 2 400 ms are left once the canvas is up.
      await reactions.settle();
      expect(sweeps(950)).toHaveLength(0);
      expect(sweeps(2400)).toHaveLength(1);
    });

    it('draws the line in again with a catch-up that starts later, over its length', async () => {
      jest.useFakeTimers();
      const reactions = reactionsByHand();
      let current: ReturnType<typeof lean> | null = null;
      const leanSweep = { get: () => current, set: () => {} } as never;
      const view = await renderOverlay({ lines: LINE, nextKey: 'dhuhr', leanSweep });
      await reactions.settle();
      expect(sweeps(950)).toHaveLength(1);
      // The entrance has run out; minutes later the app comes back and the camera catches up.
      await act(async () => { jest.advanceTimersByTime(5000); });
      current = lean(1, 2400);
      reactions.rendering();
      await view.rerender(overlay({ lines: LINE, nextKey: 'dhuhr', leanSweep }));
      await reactions.settle(0);
      expect(sweeps(2400)).toHaveLength(1);
    });

    it('leaves a line alone that the camera will not end on', async () => {
      jest.useFakeTimers();
      const reactions = reactionsByHand();
      let current: ReturnType<typeof lean> | null = null;
      const leanSweep = { get: () => current, set: () => {} } as never;
      const view = await renderOverlay({ lines: LINE, nextKey: 'dhuhr', leanSweep });
      await reactions.settle();
      await act(async () => { jest.advanceTimersByTime(5000); });
      current = { ...lean(1, 2400), camera: { ...CAMERA, lon: -100 } };
      reactions.rendering();
      await view.rerender(overlay({ lines: LINE, nextKey: 'dhuhr', leanSweep }));
      await reactions.settle(0);
      expect(sweeps(2400)).toHaveLength(0);
    });
  });

  it('scrubbing interrupts a pending entrance and exposes the full current path', async () => {
    const view = await renderOverlay({ lines: LINE, nextKey: 'dhuhr', entranceEnabled: false });
    await view.rerender(overlay({ lines: LINE, nextKey: 'dhuhr', preview: true }));
    expect(strokes()).toHaveLength(6); // wake, glow, three of edge, core
    for (const node of strokes()) expect(node.props.end).toBe(1);
  });

  // Offline the map may never paint, and the entrance waited for it: the one line the reader
  // most needs was drawn at zero length for as long as the outage lasted.
  it('draws the next line whole while the basemap is in trouble, and once when it recovers', async () => {
    jest.useFakeTimers();
    const reactions = reactionsByHand();
    const props = { lines: LINE, nextKey: 'dhuhr' as const };
    const view = await renderOverlay({ ...props, entranceEnabled: false, still: true });
    await reactions.settle();
    expect(strokes()).toHaveLength(6); // wake, glow, three of edge, core
    for (const node of strokes()) expect(node.props.end.value).toBe(1);
    reactions.rendering();
    await view.rerender(overlay(props));
    await reactions.settle();
    for (const node of strokes()) expect(node.props.end.value).toBe(1);
    expect(sweeps(950)).toHaveLength(0);
  });

  it('shows the full path immediately when reduced motion is enabled', async () => {
    wrapped.useReducedMotion.mockReturnValue(true);
    await renderOverlay({ lines: LINE, nextKey: 'dhuhr' });
    expect(strokes()).toHaveLength(6); // wake, glow, three of edge, core
    for (const node of strokes()) expect(node.props.end.value).toBe(1);
  });
});

// THE REPORT THIS ANSWERS: at Maghrib and ʿIshāʾ the reader could "hardly see" their own
// position or a mosque. Both are native MapLibre layers UNDER this canvas, so the dusk and
// night wash tinted them like the land. The wash is now erased (dstOut) exactly where they
// sit. The shader is a native RuntimeEffect the jest mock never builds, so each test here
// switches the wash on first — without it there is nothing to erase and nothing is drawn.
describe('keeping the reader’s dot and the mosques clear of the wash', () => {
  // On screen under CAMERA (Malmö is not: it sits below the test viewport's bottom edge).
  const UPPSALA: [number, number] = [17.6389, 59.8586];
  const LONDON: [number, number] = [-0.1276, 51.5072];

  /** The holes of the most recent path that cut any. One list per BUILD, because a derived
   *  path is built once when the overlay mounts and again each time Reanimated re-runs it:
   *  the question is what one build cuts, not how many builds there were. */
  function recordHoles(): () => { x: number; y: number; r: number }[] {
    const builds: { x: number; y: number; r: number }[][] = [];
    jest.spyOn(Skia.PathBuilder, 'Make').mockImplementation(() => {
      const circles: { x: number; y: number; r: number }[] = [];
      const builder = {
        moveTo: () => builder,
        lineTo: () => builder,
        addCircle: (x: number, y: number, r: number) => {
          if (circles.length === 0) builds.push(circles);
          circles.push({ x, y, r });
          return builder;
        },
        detach: () => ({}),
      };
      return builder as never;
    });
    return () => builds.at(-1) ?? [];
  }

  const withWash = () => jest.spyOn(Skia.RuntimeEffect, 'Make').mockReturnValue({} as never);
  const erasers = () =>
    allRendered((node) => node.props.blendMode === 'dstOut' && typeof node.type !== 'string');

  it('clears the reader’s dot, wherever it is on screen', async () => {
    withWash();
    await renderOverlay();
    const dot = erasers().find((node) => node.props.r != null);
    expect(dot).toBeDefined();
    const at = project(STOCKHOLM[0], STOCKHOLM[1], CAMERA);
    expect(dot!.props.cx.value).toBeCloseTo(at.x, 6);
    expect(dot!.props.cy.value).toBeCloseTo(at.y, 6);
  });

  it('clears each mosque speck on screen, a little wider than the speck', async () => {
    withWash();
    const holes = recordHoles();
    await renderOverlay({ mosquePoints: [STOCKHOLM, UPPSALA, LONDON] });
    // London is off-frame: no hole is cut for a speck nobody can see.
    expect(holes()).toHaveLength(2);
    const at = project(UPPSALA[0], UPPSALA[1], CAMERA);
    const uppsala = holes().find((h) => Math.abs(h.x - at.x) < 1e-6 && Math.abs(h.y - at.y) < 1e-6);
    expect(uppsala).toBeDefined();
    expect(uppsala!.r).toBeGreaterThan(atZoom(DUST_RADIUS_STOPS, CAMERA.zoom));
  });

  it('builds mosque holes without subscribing their geometry to the moving camera’s opacity fade', async () => {
    // A settling pan used to rebuild every visible circle on each frame of the
    // fade, even though only the erase path's opacity was changing.
    withWash();
    const holes = recordHoles();
    const derived = wrapped.useDerivedValue;
    await renderOverlay({ mosquePoints: [STOCKHOLM, UPPSALA] });
    const dot = erasers().find((node) => node.props.r != null)!;
    const specks = erasers().find((node) => node.props.path != null)!;
    const pathIndex = derived.mock.results.findIndex((result) => result.value === specks.props.path);
    const build = derived.mock.calls[pathIndex]![0] as (() => unknown) & { __closure?: Record<string, unknown> };
    const before = holes();
    build();
    // A fresh build, cutting the same two holes…
    expect(holes()).not.toBe(before);
    expect(holes()).toHaveLength(2);
    // …by a worklet that does not hold the fade at all. Reanimated re-runs a derived value
    // when a shared value in its closure changes, so what the closure holds IS what the
    // path is subscribed to. (The fade itself is a real shared value: it must exist, and be
    // something the closure could have captured, for its absence to mean anything.)
    expect(build.__closure).toBeDefined();
    expect(dot.props.opacity).toEqual(expect.objectContaining({ get: expect.any(Function) }));
    expect(Object.values(build.__closure!)).not.toContain(dot.props.opacity);
  });

  // THE REPORT THIS ANSWERS: a pale blob trailing the dot whenever the map was dragged. The
  // holes follow a camera mirror that runs behind the map, so they close while it moves; but
  // every frame of the move started the close over, and it never finished.
  it('closes the holes early in a move, cuts none during it, and opens them once it rests', async () => {
    jest.useFakeTimers();
    withWash();
    const holes = recordHoles();
    const camera = library.makeMutable<Camera>(CAMERA);
    await renderOverlay({ camera, mosquePoints: [STOCKHOLM, UPPSALA] });
    const open = () => erasers().find((node) => node.props.r != null)!.props.opacity.value;
    // Back and forth, so the reader's town is on screen, and could be cut, all the way through.
    const move = async (frames: number) => {
      for (let i = 0; i < frames; i++) {
        await act(async () => {
          camera.set({ ...CAMERA, lon: CAMERA.lon + (i % 2 ? 0 : 0.12) });
          jest.advanceTimersByTime(16);
        });
      }
    };
    const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
    expect(open()).toBe(1);
    await move(7);
    expect(open()).toBe(0);
    const cut = holes();
    await move(60);
    expect(open()).toBe(0);
    expect(holes()).toBe(cut);
    await wait(130);
    expect(open()).toBe(0);
    await wait(300);
    expect(open()).toBe(1);
    expect(holes()).not.toBe(cut);
    // The next move closes them again.
    await move(7);
    expect(open()).toBe(0);
  });

  it('stops clearing once the specks have handed over to the glyphs', async () => {
    // A hole past this point would uncover an empty patch of daylight, or one where
    // collision has culled a glyph.
    withWash();
    const holes = recordHoles();
    // Centred on Stockholm, so its speck WOULD be on screen — the zoom alone must stop it.
    const cityView = { ...CAMERA, lon: STOCKHOLM[0], lat: STOCKHOLM[1], zoom: 9 };
    await renderOverlay({ mosquePoints: [STOCKHOLM, UPPSALA], camera: shared(cityView) });
    expect(holes()).toHaveLength(0);
  });

  it('cuts no mosque holes when the reader has hidden the mosques', async () => {
    withWash();
    await renderOverlay({ mosquePoints: [] });
    expect(erasers().filter((node) => node.props.path != null)).toHaveLength(0);
  });

  it('draws nothing at all when there is no wash to erase', async () => {
    const holes = recordHoles();
    await renderOverlay({ mosquePoints: [STOCKHOLM] });
    expect(erasers()).toHaveLength(0);
    expect(holes()).toHaveLength(0);
  });
});

describe('a line fading out', () => {
  // THE BUG THIS PINS: a line that vanished kept its last contour for the 300 ms fade, but
  // measured its drift from the NEW geometryNow, so it jumped east by a tick's worth of
  // drift (~550 px at z11) at the start of every fade. It must keep drifting from the
  // instant its own contour was traced.
  it('keeps drifting from the instant its own contour was traced', async () => {
    const translations: number[] = [];
    jest.spyOn(Skia, 'Matrix').mockImplementation(() => {
      const matrix = {
        translate: (x: number) => { translations.push(x); return matrix; },
        scale: () => matrix,
      };
      return matrix as never;
    });
    const now = DAY_START + DAY_MS / 2;
    const traced = now - 45_000;
    const view = await renderOverlay({ lines: LINE, geometryNow: traced });
    const whileActive = translations.at(-1)!;
    // The next rebuild no longer has this prayer, and is traced for the present instant.
    await view.rerender(overlay({ lines: [], geometryNow: now }));
    expect(strokes().length).toBeGreaterThan(0); // still fading (the mock never finishes it)
    // Same clock, same contour, same drift: the fading line has not moved at all.
    expect(translations.at(-1)).toBeCloseTo(whileActive, 6);
    // …and that drift is real: 45 s at z4.5 is ~6 px west of the traced position.
    const ws = 512 * 2 ** CAMERA.zoom;
    expect(project(18, 59, CAMERA).x - whileActive).toBeGreaterThan(0);
    expect(Math.abs(project(18, 59, CAMERA).x - whileActive - (ws * 45_000) / DAY_MS)).toBeLessThan(0.1);
  });
});

describe('the arrival bloom', () => {
  // THE BUG THIS PINS: the bloom replayed whenever the overlay remounted (the map lesson,
  // a reset), so one arrival could bloom again minutes later.
  it('plays once per arrival, however often the overlay mounts', async () => {
    const timing = wrapped.withTiming;
    const blooms = () => timing.mock.calls.filter(([, config]) => config?.duration === 2400).length;
    const arrival = { prayer: 'maghrib' as const, id: DAY_START + 71_000_000 };
    const first = await renderOverlay({ arrival });
    expect(blooms()).toBe(1);
    await first.unmount();
    await renderOverlay({ arrival });
    expect(blooms()).toBe(1);
    await renderOverlay({ arrival: { ...arrival, prayer: 'isha', id: arrival.id + 5_000_000 } });
    expect(blooms()).toBe(2);
  });

  /** The overlay's reactions to the clock, run by hand between two instants of a preview. */
  async function previewed(from: number, to: number, extra: Partial<Parameters<typeof overlay>[0]> = {}) {
    let now = from;
    jest.spyOn(renderClock, 'useSolarRenderNow').mockReturnValue({ get: () => now } as never);
    const reactions: [() => unknown, (now: never, before: never) => void][] = [];
    wrapped.useAnimatedReaction.mockImplementation((prepare, react) => { reactions.push([prepare, react]); });
    await renderOverlay({ preview: true, ...extra });
    const before = reactions.map(([prepare]) => prepare());
    wrapped.withTiming.mockClear();
    now = to;
    await act(() => { reactions.forEach(([prepare, react], i) => { react(prepare() as never, before[i] as never); }); });
    return (ms: number) => wrapped.withTiming.mock.calls.filter(([, config]) => config?.duration === ms).length;
  }
  const maghrib = DAY_START + 15 * 3_600_000;
  const MIN = 60_000;

  it('also plays when a preview carries the line past the dot, either way', async () => {
    const moments = [{ prayer: 'maghrib' as const, at: maghrib }];
    expect((await previewed(maghrib - 5 * MIN, maghrib + MIN, { moments }))(2400)).toBe(1);
    expect((await previewed(maghrib + 5 * MIN, maghrib - MIN, { moments }))(2400)).toBe(1);
    // A tapped row lands on the prayer itself, and leaving it again is no second arrival.
    expect((await previewed(maghrib - 90 * MIN, maghrib, { moments }))(2400)).toBe(1);
    expect((await previewed(maghrib, maghrib + MIN, { moments }))(2400)).toBe(0);
    // Not reached, and passed too far for the eye to have followed.
    expect((await previewed(maghrib - 5 * MIN, maghrib - MIN, { moments }))(2400)).toBe(0);
    expect((await previewed(maghrib - 5 * MIN, maghrib + 90 * MIN, { moments }))(2400)).toBe(0);
    // The live clock has its own arrival.
    expect((await previewed(maghrib - MIN, maghrib + MIN, { moments, preview: false }))(2400)).toBe(0);
  });

  it('rolls the sky to an hour the reader jumped to, once, and never for a drag', async () => {
    let armed = true;
    const rollSky = { get: () => armed, set: (next: boolean) => { armed = next; } } as never;
    expect((await previewed(maghrib - 90 * MIN, maghrib, { rollSky }))(520)).toBe(1);
    expect(armed).toBe(false);
    expect((await previewed(maghrib - 90 * MIN, maghrib, { rollSky }))(520)).toBe(0);
    expect((await previewed(maghrib - MIN, maghrib, { rollSky: shared(true) }))(520)).toBe(0);
  });
});

// The app is taken out of the pocket hours later: the live instant is simply another one.
describe('coming back to a map that has been away', () => {
  const HOUR = 3_600_000;
  const opacityOf = (node: { props: Record<string, unknown> }) => now(node.props.opacity);
  // The mock gives every Skia primitive the same component, so a wash is told by its shader.
  const washes = () => allOfType(Fill).filter((node) =>
    ([node.props.children].flat() as { props?: { uniforms?: unknown } }[]).some((child) => child?.props?.uniforms));

  async function away(from: number, to: number, days = 0) {
    jest.useFakeTimers();
    jest.spyOn(Skia.RuntimeEffect, 'Make').mockReturnValue({} as never);
    const nowFraction = library.makeMutable(from / DAY_MS);
    const props = { nowFraction, lines: LINE, geometryNow: DAY_START + from };
    const view = await renderOverlay(props);
    await act(async () => { jest.advanceTimersByTime(1000); });
    const dayStart = DAY_START + days * DAY_MS;
    await view.rerender(overlay({ ...props, dayStart, geometryNow: dayStart + to }));
    await act(async () => { nowFraction.set(to / DAY_MS); jest.advanceTimersByTime(32); });
    return washes().map(opacityOf);
  }

  it('fades the sky that was there out as the present one fades in', async () => {
    const [present, past] = await away(15 * HOUR, 19 * HOUR);
    expect(past).toBeGreaterThan(0.8);
    expect(present! + past!).toBeCloseTo(1, 6);
    await act(async () => { jest.advanceTimersByTime(600); });
    expect(washes().map(opacityOf)).toEqual([1, 0]);
  });

  it('leaves the sky alone over a few minutes, and at midnight, where only the date changes', async () => {
    expect(await away(15 * HOUR, 15 * HOUR + 5 * 60_000)).toEqual([1, 0]);
    expect(await away(DAY_MS - 1000, 1000, 1)).toEqual([1, 0]);
  });

  // Seen on a device: the sky was ʿIshāʾ's while Maghrib's line still glowed across it, for as
  // long as the new contour took to be traced and drawn.
  it('takes the old line away with the old sky, before the new line has come', async () => {
    jest.useFakeTimers();
    jest.spyOn(Skia.RuntimeEffect, 'Make').mockReturnValue({} as never);
    const lineShown = () => {
      const group = allOfType(Group).filter((node) => [node.props.children].flat(3)
        .some((child) => (child as { props?: { path?: unknown } } | null)?.props?.path) && node.props.opacity != null);
      return opacityOf(group.at(-1)!);
    };
    const nowFraction = library.makeMutable((15 * HOUR) / DAY_MS);
    const props = { nowFraction, lines: LINE, geometryNow: DAY_START + 15 * HOUR };
    const view = await renderOverlay(props);
    await act(async () => { jest.advanceTimersByTime(1000); });
    expect(lineShown()).toBe(1);
    // An ordinary tick late, and even a few minutes: it stays.
    await act(async () => { nowFraction.set((15 * HOUR + 5 * 60_000) / DAY_MS); jest.advanceTimersByTime(32); });
    expect(lineShown()).toBe(1);
    await act(async () => { nowFraction.set((18 * HOUR) / DAY_MS); jest.advanceTimersByTime(32); });
    expect(lineShown()).toBeLessThanOrEqual(opacityOf(washes()[1]!) + 0.02);
    expect(lineShown()).toBeGreaterThan(0.8);
    await act(async () => { jest.advanceTimersByTime(600); });
    expect(lineShown()).toBe(0);
    await view.rerender(overlay({ ...props, lines: [...LINE], geometryNow: DAY_START + 18 * HOUR }));
    await act(async () => { jest.advanceTimersByTime(48); });
    expect(lineShown()).toBeLessThan(0.6);
    await act(async () => { jest.advanceTimersByTime(600); });
    expect(lineShown()).toBe(1);
  });

  it('brings a line up softly where it was not a moment ago, and never on an ordinary tick', async () => {
    const fades = () => wrapped.withTiming.mock.calls.filter(([to, config]) => to === 1 && config?.duration === 300).length;
    const at = DAY_START + 12 * HOUR;
    const view = await renderOverlay({ lines: LINE, geometryNow: at });
    await view.rerender(overlay({ lines: [...LINE], geometryNow: at + 30_000 }));
    expect(fades()).toBe(0);
    await view.rerender(overlay({ lines: [...LINE], geometryNow: at + 2 * HOUR }));
    expect(fades()).toBe(1);
    // A prayer whose line enters the map in the ordinary course of the day.
    await view.rerender(overlay({ lines: [...LINE, { ...LINE[0]!, prayer: 'asr' }], geometryNow: at + 2 * HOUR + 30_000 }));
    expect(fades()).toBe(2);
  });
});

it('lets the names in only once the line is on its way', async () => {
  jest.useFakeTimers();
  const namesIn = library.makeMutable(0);
  await renderOverlay({ lines: LINE, namesIn });
  await act(async () => { jest.advanceTimersByTime(400); });
  expect(namesIn.get()).toBe(0);
  await act(async () => { jest.advanceTimersByTime(700); });
  expect(namesIn.get()).toBe(1);
});

it('melts ʿAṣr into the latitude it ends at, and only while it is drawn', async () => {
  const asr = [{ ...LINE[0]!, prayer: 'asr' as const }];
  const ramps = () => allRendered((node) => node.type === Fill && node.props.blendMode === 'dstOut').length;
  const view = await renderOverlay({ lines: asr, asrEnd: 64.4 });
  expect(ramps()).toBe(1);
  await view.rerender(overlay({ lines: LINE, asrEnd: 64.4 }));
  expect(ramps()).toBe(0);
  await view.rerender(overlay({ lines: asr, asrEnd: null }));
  expect(ramps()).toBe(0);
});

describe('the polar boundary dashes', () => {
  // The dash pattern used to start at screen x = 0, so in a pan the dashes stood still
  // while the boundary slid under them. Phased by the ground, they travel with the map.
  it('move with the ground in a pan', async () => {
    const boundary = { lat: 67.41, kind: 'polar-night' as const };
    const phaseAt = async (lon: number) => {
      await renderOverlay({ polarBoundary: boundary, camera: shared({ ...CAMERA, lon }) });
      // The mocked Path renders nothing, so its effect is read off the element it was given
      // (by its props: the mock gives every Skia primitive the same component).
      const line = allOfType(Path).find((node) => node.props.strokeWidth === 1)!;
      const children = [line.props.children].flat() as { props?: { intervals?: number[]; phase?: { value: number } } }[];
      return children.find((child) => child?.props?.intervals)!.props!.phase!.value;
    };
    const ws = 512 * 2 ** CAMERA.zoom;
    // A pan of exactly 3 px east of the camera moves the pattern 3 px.
    const a = await phaseAt(CAMERA.lon);
    const b = await phaseAt(CAMERA.lon + (3 / ws) * 360);
    expect((b - a + 10) % 10).toBeCloseTo(3, 6);
    for (const phase of [a, b]) {
      expect(phase).toBeGreaterThanOrEqual(0);
      expect(phase).toBeLessThan(10);
    }
  });
});

it('adds a finite trace only for an explicit, motion-enabled preview', async () => {
  const props = { lines: LINE, nextKey: 'dhuhr' as const, preview: true, entranceEnabled: true };
  const view = await renderOverlay(props);
  const count = () => allOfType(Path).filter(p => p.props.strokeWidth === 6).length;
  expect(count()).toBe(0);
  await view.rerender(overlay({ ...props, selectionAt: DAY_START }));
  expect(count()).toBe(1);
  await view.rerender(overlay({ ...props, selectionAt: DAY_START, entranceEnabled: false }));
  expect(count()).toBe(0);
});

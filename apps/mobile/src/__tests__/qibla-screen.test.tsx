// Qibla, mounted, for the two readers the dial does not serve: the one who cannot see it, and
// the one whose phone has no compass. The dial's own states are in screens.test.tsx.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { AccessibilityInfo, Platform } from 'react-native';

import Qibla from '@/app/qibla';
import { IntroProvider } from '@/lib/intro-context';
import { LocationProvider } from '@/lib/location/context';
import { qiblaBearing } from '@/lib/qibla';
import { SettingsProvider } from '@/lib/settings/context';

const STOCKHOLM = { latitude: 59.3293, longitude: 18.0686 };
type Emit = (h: { trueHeading: number; magHeading: number; accuracy: number }) => void;
let emit: Emit | null = null;

const open = () => render(<SettingsProvider><IntroProvider><LocationProvider><Qibla /></LocationProvider></IntroProvider></SettingsProvider>);
async function face(heading: number) {
  await waitFor(() => expect(emit).not.toBeNull());
  await act(async () => { emit?.({ trueHeading: heading, magHeading: heading, accuracy: 3 }); });
}

beforeEach(() => {
  emit = null;
  jest.mocked(Location.watchHeadingAsync).mockImplementation((async (cb: Emit) => {
    emit = cb;
    return { remove: jest.fn() };
  }) as never);
});

describe('at the lock', () => {
  const os = Platform.OS;
  const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  beforeEach(() => { say.mockClear(); });
  afterEach(() => { Platform.OS = os; });

  // Android's live region says the same sentence in the same moment.
  it.each([['ios', 1], ['android', 0]] as const)('announces it itself on %s %d time(s)', async (system, times) => {
    Platform.OS = system;
    await open();
    await face(qiblaBearing(STOCKHOLM));
    expect(screen.getByLabelText('Du är vänd mot Mecka').props.accessibilityLiveRegion).toBe('polite');
    expect(say.mock.calls.filter(([text]) => text === 'Du är vänd mot Mecka')).toHaveLength(times);
  });

  it('says a single degree in the singular', async () => {
    await open();
    await face(qiblaBearing(STOCKHOLM) - 1);
    expect(screen.getByLabelText(/^1 grad från qibla\. Qibla \d+ grader från norr$/)).toBeTruthy();
  });
});

describe('without a compass', () => {
  beforeEach(() => {
    jest.mocked(Location.watchHeadingAsync).mockRejectedValue(new Error('no magnetometer'));
  });
  afterEach(() => { jest.useRealTimers(); });

  /** Only the clock is pinned: every timer stays real, so the library's own waiting works. */
  const at = (iso: string) => jest.useFakeTimers({
    now: new Date(iso),
    doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate',
      'nextTick', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback',
      'cancelIdleCallback', 'performance', 'hrtime'],
  });

  it('goes by the Sun while it is up', async () => {
    at('2026-06-21T06:00Z');
    await open();
    expect(await screen.findByText('Kompassen är inte tillgänglig på den här telefonen.')).toBeTruthy();
    expect(screen.getByText('Just nu ligger qibla 56 grader till höger om solen.')).toBeTruthy();
  });

  it('does not mention it at night', async () => {
    at('2026-12-23T20:00Z');
    await open();
    expect(await screen.findByText('Kompassen är inte tillgänglig på den här telefonen.')).toBeTruthy();
    expect(screen.queryByText(/solen|skugga/)).toBeNull();
  });
});

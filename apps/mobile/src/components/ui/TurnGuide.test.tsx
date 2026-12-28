// What a reader who does not see the dial hears while turning. Android has the live region;
// iOS has no such thing, and the cue used to change there without a word.
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { act, render } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';

import type { AimTurn } from '@/lib/aim';
import { lightPalette } from '@/theme/tokens';

import { StatusPill } from './StatusPill';
import { TurnReadout } from './TurnGuide';

const os = Platform.OS;
const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => undefined);
const said = () => say.mock.calls.map(([text]) => text);

beforeEach(() => {
  jest.useFakeTimers();
  say.mockClear();
  Platform.OS = 'ios';
});
afterEach(() => {
  Platform.OS = os;
  jest.useRealTimers();
});

const readout = (dir: AimTurn['dir'], deg = 40, aligned = false) => (
  <TurnReadout turn={{ dir, deg }} aligned={aligned} near={false} lockLabel="Du är vänd mot Mecka" reading="" c={lightPalette} />
);
const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });

it('says which way to turn, once per direction and never for the degrees', async () => {
  const view = await render(readout('left', 90));
  await wait(1000);
  await view.rerender(readout('left', 60));
  await wait(1000);
  await view.rerender(readout('right', 12));
  await wait(1000);
  expect(said()).toEqual(['Vrid åt vänster', 'Vrid åt höger']);
});

it('keeps quiet about a direction the reader only swings past', async () => {
  const view = await render(readout('right'));
  await wait(1000);
  for (const dir of ['around', 'left', 'around'] as const) {
    await view.rerender(readout(dir));
    await wait(300);
  }
  await view.rerender(readout('right'));
  await wait(1000);
  expect(said()).toEqual(['Vrid åt höger']);
});

it('leaves the lock to the screen, and a cue still waiting is dropped by it', async () => {
  const view = await render(readout('left'));
  await wait(300);
  await view.rerender(readout('left', 1, true));
  await wait(2000);
  expect(said()).toEqual([]);
});

it('says nothing on Android, which reads the live region', async () => {
  Platform.OS = 'android';
  await render(readout('left'));
  await wait(1000);
  expect(said()).toEqual([]);
});

it('says that the compass is looking, but leaves calibration to the screens', async () => {
  const view = await render(<StatusPill icon="navigationArrow" text="Söker riktning…" tone="neutral" c={lightPalette} />);
  await wait(1000);
  await view.rerender(<StatusPill icon="compassCalibration" text="Rör telefonen i en åtta" tone="neutral" c={lightPalette} />);
  await wait(1000);
  expect(said()).toEqual(['Söker riktning…']);
});

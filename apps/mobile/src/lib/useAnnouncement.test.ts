import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { renderHook } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';

import { useAnnouncement } from './useAnnouncement';

const os = Platform.OS;
const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => undefined);

beforeEach(() => { say.mockClear(); });
afterEach(() => { Platform.OS = os; });

const run = async (values: (string | null)[]) => {
  const { rerender } = await renderHook(({ text }: { text: string | null }) => useAnnouncement(text),
    { initialProps: { text: values[0]! } });
  for (const text of values.slice(1)) await rerender({ text });
};

it('speaks once for each new text on iOS, without interrupting', async () => {
  Platform.OS = 'ios';
  await run([null, 'Sväng vänster', 'Sväng vänster', 'Sväng höger', null]);
  expect(say.mock.calls).toEqual([['Sväng vänster', { queue: true }], ['Sväng höger', { queue: true }]]);
});

it('leaves Android to its live regions', async () => {
  Platform.OS = 'android';
  await run(['Sväng vänster', 'Sväng höger']);
  expect(say).not.toHaveBeenCalled();
});

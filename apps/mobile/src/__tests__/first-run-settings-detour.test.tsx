import { expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactNode } from 'react';

import Berakning from '@/app/(settings)/berakning';
import Bonetider from '@/app/bonetider';
import { loadIntro } from '@/lib/intro';
import { IntroProvider } from '@/lib/intro-context';
import { LocationProvider } from '@/lib/location/context';
import { SettingsProvider } from '@/lib/settings/context';
import { storage } from '@/lib/storage';

it('keeps the calculation method detour behind a successful progress write', async () => {
  const tree = (page: ReactNode) => (
    <SettingsProvider><IntroProvider><LocationProvider>{page}</LocationProvider></IntroProvider></SettingsProvider>
  );
  const app = await render(tree(<Bonetider />));
  const save = storage.setItem;
  const failed = jest.spyOn(storage, 'setItem').mockImplementation((key, value) =>
    key === 'introStep:v1' ? Promise.reject(new Error('disk busy')) : save(key, value));
  try {
    await fireEvent.press(screen.getByLabelText('Välj min stad'));
    await fireEvent.press(screen.getByText(/^Beräkning:/));
    expect(screen.getByText('Det gick inte att spara. Försök igen.')).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  } finally { failed.mockRestore(); }

  await fireEvent.press(screen.getByText(/^Beräkning:/));
  expect(router.push).toHaveBeenCalledWith('/berakning');
  await app.rerender(tree(<Berakning />));
  await fireEvent.press(screen.getByLabelText(/^Metod:/));
  await fireEvent.press(screen.getByRole('radio', { name: /^Egyptiska myndigheten/ }));
  await app.unmount();
  expect(JSON.parse((await storage.getItem('prayerSettings:v1'))!).calculationMethod).toBe('Egyptian');
  expect(await loadIntro()).toMatchObject({ status: 'pending', history: null });
}, 30_000);

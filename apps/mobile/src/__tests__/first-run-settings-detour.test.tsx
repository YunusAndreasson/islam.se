// The first run's one detour out of the map: the calculation method, opened from the line
// beat. Beräkning writes settings, and a settings blob without the first run's durable marker
// reads as an install that predates the introduction (lib/intro), so the detour must not
// open before that marker is on disk, and the run must still be there afterwards.
import { beforeEach, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactNode } from 'react';

import Berakning from '@/app/(settings)/berakning';
import Bonetider from '@/app/bonetider';
import { loadIntro } from '@/lib/intro';
import { IntroProvider } from '@/lib/intro-context';
import { LocationProvider } from '@/lib/location/context';
import { SettingsProvider } from '@/lib/settings/context';
import { storage } from '@/lib/storage';

jest.setTimeout(30_000);

beforeEach(async () => {
  jest.clearAllMocks();
  for (const key of ['prayerSettings:v1', 'introStep:v1', 'introSeen:v1', 'firstRunBeat:v1', 'firstReadingDraft:v1', 'remindersDeclined:v1']) await storage.removeItem(key);
});

const tree = (page: ReactNode) => (
  <SettingsProvider><IntroProvider><LocationProvider>{page}</LocationProvider></IntroProvider></SettingsProvider>
);
const tap = (label: string | RegExp) => fireEvent.press(screen.getByLabelText(label));
const line = (town: string) => screen.getByLabelText(new RegExp(`^Nästa bön.* i ${town}, klockan`));

it('keeps the calculation method detour behind a successful progress write', async () => {
  await render(tree(<Bonetider />));
  await tap('Sök ort');
  await tap(/^Malmö,/);
  expect(line('Malmö')).toBeTruthy();

  const save = storage.setItem;
  const failed = jest.spyOn(storage, 'setItem').mockImplementation((key, value) =>
    key === 'introStep:v1' ? Promise.reject(new Error('disk busy')) : save(key, value));
  try {
    await tap(/^Beräkningsmetod:/);
    expect(router.push).not.toHaveBeenCalled();
    // The reader is told why nothing opened, on the beat they are looking at.
    expect(screen.getByText('Det gick inte att spara. Försök igen.')).toBeTruthy();
  } finally { failed.mockRestore(); }

  await tap(/^Beräkningsmetod:/);
  expect(router.push).toHaveBeenCalledWith('/berakning');
});

it('survives a method change on Beräkning and a relaunch, and opens on the same town', async () => {
  const app = await render(tree(<Bonetider />));
  await tap('Sök ort');
  await tap(/^Malmö,/);
  await tap(/^Beräkningsmetod:/);
  expect(router.push).toHaveBeenCalledWith('/berakning');

  await app.rerender(tree(<Berakning />));
  await tap(/^Metod:/);
  await fireEvent.press(screen.getByRole('radio', { name: /^Egyptiska myndigheten/ }));
  await app.unmount();
  expect(JSON.parse((await storage.getItem('prayerSettings:v1'))!).calculationMethod).toBe('Egyptian');
  expect(await loadIntro()).toMatchObject({ status: 'pending', history: null });

  // The process is gone; the next launch still owes the reader the rest of the run.
  await render(tree(<Bonetider />));
  expect(await screen.findByLabelText(/^Nästa bön.* i Malmö, klockan/)).toBeTruthy();
  expect(screen.getByLabelText(/^Beräkningsmetod: Egyptiska/)).toBeTruthy();
  expect(screen.getByLabelText('Steg 2 av 4')).toBeTruthy();
});

it('comes back on the beat it was left on when the stored place is read late', async () => {
  const app = await render(tree(<Bonetider />));
  await tap('Sök ort');
  await tap(/^Malmö,/);
  await tap('Fortsätt');
  expect(await screen.findByLabelText('Steg 3 av 4')).toBeTruthy();
  await app.unmount();

  // A cold start reads the settings from disk while the first frame is already up. Until they
  // arrive the reader looks like one with no place; deciding the opening beat on that frame
  // sent everyone who had been interrupted back to »Välj ort«.
  const read = storage.getItem;
  let arrive!: () => void;
  const disk = new Promise<void>(done => { arrive = done; });
  const slow = jest.spyOn(storage, 'getItem').mockImplementation(key =>
    key === 'prayerSettings:v1' ? disk.then(() => read(key)) : read(key));
  try {
    await render(tree(<Bonetider />));
    expect(screen.queryByText('Välj ort')).toBeNull();
    await act(async () => { arrive(); });
    expect(await screen.findByLabelText('Steg 3 av 4')).toBeTruthy();
    expect(screen.queryByText('Välj ort')).toBeNull();
  } finally { slow.mockRestore(); }
});

// Beräkning has to explain the one thing that makes it look broken: at Swedish latitudes the
// high-latitude rule, and not the method, often sets Fajr and ʿIshāʾ.
import { beforeEach, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import Berakning from '@/app/(settings)/berakning';
import { LocationProvider } from '@/lib/location/context';
import { SettingsProvider } from '@/lib/settings/context';
import { DEFAULT_SETTINGS, type PrayerSettings } from '@/lib/settings/types';
import { useSettingsClock } from '@/lib/settings/useSettingsClock';

jest.mock('@/lib/settings/useSettingsClock', () => ({ useSettingsClock: jest.fn() }));

const MALMO = { name: 'Malmö', latitude: 55.605, longitude: 13.0038 };
const GOTEBORG = { name: 'Göteborg', latitude: 57.7089, longitude: 11.9746 };
const UMEA = { name: 'Umeå', latitude: 63.8258, longitude: 20.263 };

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.mocked(useSettingsClock).mockReturnValue(new Date('2026-12-23T11:00:00Z'));
});

async function open(manualLocation: typeof MALMO, patch: Partial<PrayerSettings> = {}) {
  await AsyncStorage.setItem('prayerSettings:v1',
    JSON.stringify({ ...DEFAULT_SETTINGS, locationMode: 'manual', manualLocation, ...patch }));
  await render(<SettingsProvider><LocationProvider><Berakning /></LocationProvider></SettingsProvider>);
  await act(async () => {});
}

it.each([
  [UMEA, 'I dag bestäms Fajr och ʿIshāʾ av regeln för höga breddgrader, inte av metodens vinkel.'],
  [GOTEBORG, 'I dag bestäms Fajr av regeln för höga breddgrader, inte av metodens vinkel.'],
])('names the prayers the rule decides today in $name', async (place, sentence) => {
  await open(place);
  expect(screen.getByText(sentence)).toBeTruthy();
});

it('says nothing where the method decides, and tells what »Automatiskt« picked', async () => {
  await open(MALMO);
  expect(screen.queryByText(/av regeln för höga breddgrader/)).toBeNull();
  expect(screen.getByText('Här: en sjundedel av natten')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Höga breddgrader: Automatiskt'));
  await fireEvent.press(screen.getByRole('radio', { name: /^Skymningsvinkel/ }));
  expect(screen.queryByText(/^Här:/)).toBeNull();
});

it('keeps the warning about missing times beside it', async () => {
  await open(UMEA, { polarCircleResolution: 'unresolved' });
  expect(screen.getByText(/metodens vinkel\. Under midnattssolen kan Fajr och ʿIshāʾ stå utan tid\.$/)).toBeTruthy();
});

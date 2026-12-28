import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { NavRow } from '@/components/settings/NavRow';
import { useLocation, useLocationStatus } from '@/lib/location/context';
import { openSystemSettings, openSystemSettingsLabel, openSystemSettingsA11yLabel } from '@/lib/system-settings';
import { useAnnouncement } from '@/lib/useAnnouncement';
import { useHapticFeedback } from '@/lib/useHapticFeedback';
import { hapticSuccess, hapticWarning } from '@/lib/haptics';
import { PlacePicker } from '@/components/settings/PlacePicker';
import { useSettingsColors, type SettingsColors } from '@/components/settings/theme';
import { SettingsHeader } from '@/components/settings/SettingsHeader';
import { ANALYTICS_EVENTS, analytics, type LocationContext } from '@/lib/analytics';
import { namedPlace, nearestPlace } from '@/lib/places/nearest';
import type { SwedishPlace } from '@/lib/places/data';
import { useSettings } from '@/lib/settings/context';
import { DEFAULT_COORDS } from '@/lib/settings/types';
import { space, type } from '@/theme/tokens';

// Manual mode has an honest fallback: Stockholm is already the coordinate used for
// prayer times when no city has been persisted yet. Pass its canonical dataset point to
// the picker as the effective selection so the screen does not claim that nothing is
// selected while the rest of the app is visibly using Stockholm. The introduction still
// passes `null` directly and therefore keeps its genuine first-choice state.
const defaultPlace = nearestPlace(DEFAULT_COORDS.latitude, DEFAULT_COORDS.longitude).place;
const DEFAULT_PICKER_LOCATION = {
  name: defaultPlace.name,
  latitude: defaultPlace.lat,
  longitude: defaultPlace.lon,
};

/** Which surface sent the reader here, for Location Set: the map's location card and the
 *  dock's place button say so in `?from=`, Inställningar is the default. */
function contextFrom(from: string | undefined): LocationContext {
  return from === 'map_card' || from === 'dock' ? from : 'settings';
}

export default function BytPlats() {
  const router = useRouter();
  const { settings, update } = useSettings();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const colors = useSettingsColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const picked = useRef(false);
  const selected = settings.locationMode === 'manual'
    ? settings.manualLocation ?? DEFAULT_PICKER_LOCATION : null;
  const { refresh, locating } = useLocationStatus();
  const { permissionBlocked } = useLocation();
  const feedback = useHapticFeedback();
  const [error, setError] = useState('');
  useAnnouncement(error);
  const request = useRef(0);
  useFocusEffect(useCallback(() => () => { request.current++; }, []));

  const finish = (source: 'manual' | 'gps') => {
    void analytics.track(ANALYTICS_EVENTS.LOCATION_SET, { source, context: contextFrom(from) });
    router.dismissTo(contextFrom(from) === 'settings' ? '/(settings)/installningar' : '/bonetider');
  };

  const chooseGps = async () => {
    if (locating || picked.current) return;
    const token = ++request.current;
    const notify = feedback();
    setError('');
    const outcome = await refresh('settings');
    if (request.current !== token || picked.current || outcome === 'busy') return;
    if (outcome !== 'ok') {
      setError(outcome === 'error' ? 'Det gick inte att hämta din plats. Försök igen.'
        : 'Appen får inte använda din plats.');
      notify(hapticWarning);
      return;
    }
    picked.current = true;
    update({ locationMode: 'gps' });
    notify(hapticSuccess);
    finish('gps');
  };

  const handlePick = (p: SwedishPlace): void => {
    if (picked.current) return;
    picked.current = true;
    update({
      locationMode: 'manual',
      manualLocation: namedPlace(p),
    });
    finish('manual');
  };

  return (
    <View style={styles.screen}>
      <SettingsHeader title="Plats" />
      <View style={styles.content}>
        <PlacePicker selected={selected} onPick={handlePick}>
          <NavRow variant="action" label={locating ? 'Hämtar plats…' : 'Använd min plats'}
            disabled={locating} onPress={() => void chooseGps()} />
          {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
          {permissionBlocked && <NavRow variant="external" label={openSystemSettingsLabel()}
            accessibilityLabel={openSystemSettingsA11yLabel('plats')} onPress={openSystemSettings} />}
        </PlacePicker>
      </View>
    </View>
  );
}

function makeStyles(colors: SettingsColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    error: { ...type.caption, color: colors.textMuted, paddingHorizontal: space.lg },
    content: { flex: 1, paddingTop: space.sm, paddingHorizontal: space.lg },
  });
}

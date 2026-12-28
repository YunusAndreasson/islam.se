import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback } from 'react';

import { ANALYTICS_EVENTS, analytics } from '@/lib/analytics';
import { useLocation, useLocationStatus } from '@/lib/location/context';
import { getLocationPermissionState } from '@/lib/location/permission';
import { noteLocationResolved } from '@/lib/location-hint';
import { locationDeniedMessage } from '@/lib/system-settings';
import { type HintProps, PermissionCard } from './PermissionCard';

export function LocationHint({ top, onClose }: HintProps) {
  const router = useRouter();
  const { refresh } = useLocationStatus();
  const { locationIsCached, label } = useLocation();

  // The same question stands in the place picker. Answered there, it is not asked again here.
  useFocusEffect(useCallback(() => {
    let focused = true;
    void getLocationPermissionState().then(state => { if (focused && state === 'granted') onClose(); });
    return () => { focused = false; };
  }, [onClose]));

  const pickCity = () => {
    router.navigate({ pathname: '/(settings)/byt-plats', params: { from: 'map_card' } });
    onClose();
  };

  return (
    <PermissionCard
      top={top}
      onClose={onClose}
      permission="location"
      title="Visa tider för din plats"
      explanation="Din plats lämnar aldrig telefonen."
      action="Använd min plats"
      actionLabel="Använd min plats för bönetider"
      errorTitle="Det gick inte att hämta din plats"
      errorMessage="Kontrollera att platstjänster är på."
      deniedMessage={locationDeniedMessage(locationIsCached ? label : undefined)}
      pickCity={pickCity}
      recheck={getLocationPermissionState}
      request={async () => {
        const outcome = await refresh('map_card');
        if (outcome === 'busy') return 'ignore';
        await noteLocationResolved();
        if (outcome === 'ok') {
          void analytics.track(ANALYTICS_EVENTS.LOCATION_SET, { source: 'gps', context: 'map_card' });
        }
        return outcome === 'blocked' ? 'denied' : outcome;
      }}
    />
  );
}

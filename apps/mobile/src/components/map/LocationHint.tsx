import { useRouter } from 'expo-router';

import { ANALYTICS_EVENTS, analytics } from '@/lib/analytics';
import { useLocation, useLocationStatus } from '@/lib/location/context';
import { noteLocationResolved } from '@/lib/location-hint';
import { locationDeniedMessage } from '@/lib/system-settings';
import { type HintProps, PermissionCard } from './PermissionCard';

export function LocationHint({ top, onClose }: HintProps) {
  const router = useRouter();
  const { refresh } = useLocationStatus();
  const { locationIsCached, label } = useLocation();

  const pickCity = () => {
    router.push({ pathname: '/(settings)/byt-plats', params: { from: 'map_card' } });
    onClose();
  };

  return (
    <PermissionCard
      top={top}
      onClose={onClose}
      permission="location"
      title="Visa tider för din plats"
      explanation="Din plats lämnar aldrig enheten."
      action="Använd min plats"
      actionLabel="Använd min plats för bönetider"
      deniedMessage={locationDeniedMessage(locationIsCached ? label : undefined)}
      pickCity={pickCity}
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

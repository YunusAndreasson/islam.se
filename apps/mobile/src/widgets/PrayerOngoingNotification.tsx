// RemoteViews are a static presentation: show the scheduled time, never a JS-derived
// "minutes remaining" value that would freeze when the app is suspended.
import { Column, Text } from '@expo/ui/jetpack-compose';
import { paddingAll } from '@expo/ui/jetpack-compose/modifiers';
import { createCustomNotification, type CustomNotificationEnvironment } from 'expo-widgets';

import type { PrayerActivityProps } from './PrayerLiveActivity';

function PrayerOngoingNotificationLayout(
  props: PrayerActivityProps,
  environment: CustomNotificationEnvironment,
) {
  'widget';
  const color = environment.colorScheme === 'dark' ? '#e8e3d8' : '#1a1712';
  const muted = environment.colorScheme === 'dark' ? '#c1c6d4' : '#6f6456';
  // The system draws the ticking countdown in the header above this.
  const heading = `${props.isMarker ? 'Fajr slutar' : props.nextArabic} ${props.nextTime}`;
  return {
    collapsed: (
      <Column modifiers={[paddingAll(4)]}>
        <Text style={{ fontSize: 18, fontWeight: 'bold' }} color={color} maxLines={1}>{heading}</Text>
      </Column>
    ),
    expanded: (
      <Column modifiers={[paddingAll(8)]}>
        <Text style={{ fontSize: 20, fontWeight: 'bold' }} color={color} maxLines={1}>{heading}</Text>
        {props.followingArabic && props.followingTime ? (
          <Text style={{ fontSize: 14 }} color={muted} maxLines={1}>
            {`Därefter ${props.followingArabic} ${props.followingTime}`}
          </Text>
        ) : null}
      </Column>
    ),
  };
}

export default createCustomNotification<PrayerActivityProps>(
  'PrayerOngoingNotification',
  PrayerOngoingNotificationLayout,
);

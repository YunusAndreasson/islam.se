import { noteNotificationResolved, recordReminderDenial } from '@/lib/notification-hint';
import { getNotificationPermissionState, requestNotificationPermission } from '@/lib/notifications';
import { beginNotificationPreferenceIntent } from '@/lib/notifications-permission';
import { notificationsBlockedMessage } from '@/lib/system-settings';
import { type HintProps, PermissionCard } from './PermissionCard';

export function NotificationHint({ top, onEnable, onClose }: HintProps & { onEnable: () => void }) {
  return (
    <PermissionCard
      top={top}
      onClose={onClose}
      permission="notifications"
      title="Påminn om bönetider"
      action="Slå på påminnelser"
      actionLabel="Slå på påminnelser om bönetider"
      deniedMessage={notificationsBlockedMessage()}
      recheck={getNotificationPermissionState}
      request={async () => {
        const isLatestIntent = beginNotificationPreferenceIntent();
        const result = await requestNotificationPermission('map_card');
        await noteNotificationResolved();
        if (!isLatestIntent()) return 'ignore';
        if (result === 'granted') onEnable();
        if (result === 'denied') await recordReminderDenial();
        if (!isLatestIntent()) return 'ignore';
        return result === 'granted' ? 'ok' : 'denied';
      }}
    />
  );
}

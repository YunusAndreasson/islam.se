import { useLocation } from '@/lib/location/context';
import { recordReminderDenial } from '@/lib/notification-hint';
import { requestNotificationPermission, syncPrayerNotifications } from '@/lib/notifications';
import { readReminderTrouble, type ReminderTrouble } from '@/lib/reminder-trouble';
import { useSettings } from '@/lib/settings/context';
import { systemNotifications } from '@/lib/system-settings';
import { type HintProps, PermissionCard } from './PermissionCard';

/** The reader has asked for reminders, and none will come. Says why, and offers the way out. */
export function ReminderTroubleHint({ trouble, top, onClose }: HintProps & { trouble: ReminderTrouble }) {
  const { coords } = useLocation();
  const { settings } = useSettings();
  // The root schedules again by itself on the way back from the system settings, but not after
  // the dialog, which never leaves the app.
  const schedule = () => syncPrayerNotifications(coords, settings, true);
  const card = { top, onClose, permission: 'notifications', fault: true } as const;
  if (trouble === 'failed') {
    return (
      <PermissionCard
        {...card}
        title="Påminnelserna kunde inte ställas in"
        action="Försök igen"
        actionLabel="Försök ställa in påminnelserna igen"
        errorMessage="Det gick inte nu heller. Prova att starta om telefonen."
        deniedMessage=""
        recheck={async () => 'unknown'}
        request={async () => await schedule() ? 'ok' : 'error'}
      />
    );
  }
  return (
    <PermissionCard
      {...card}
      title="Påminnelserna når dig inte"
      explanation="Telefonen har inte fått frågan om de får visas."
      action={`Tillåt ${systemNotifications().toLowerCase()}`}
      actionLabel={`Tillåt ${systemNotifications().toLowerCase()} för bönetider`}
      initial={trouble === 'blocked' ? 'denied' : 'ask'}
      deniedMessage={`${systemNotifications()} är avstängda för islam.se.`}
      recheck={async () => {
        const now = await readReminderTrouble(settings);
        return now === 'blocked' ? 'denied' : now === 'unasked' ? 'undetermined' : 'granted';
      }}
      request={async () => {
        const result = await requestNotificationPermission('map_card');
        if (result === 'granted') {
          void schedule();
          return 'ok';
        }
        await recordReminderDenial();
        return 'denied';
      }}
    />
  );
}

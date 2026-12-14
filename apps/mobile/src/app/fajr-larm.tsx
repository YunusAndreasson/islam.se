import NotFound from '@/app/+not-found';
import { FajrAlarmScreen } from '@/components/settings/FajrAlarmScreen';
import { alarmKit } from '@/lib/fajr-alarm';

export default function NextAlarm() {
  // AlarmKit is iOS-only: elsewhere a typed link would open an empty sheet.
  return alarmKit ? <FajrAlarmScreen once /> : <NotFound />;
}

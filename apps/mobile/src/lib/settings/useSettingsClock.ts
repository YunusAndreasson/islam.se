import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useDeviceClockRevision } from '../device-zone';

// A settings sheet can stay mounted overnight or while the reader changes
// zones. Read the actual instant on return, then align ticks to wall minutes.
export function useSettingsClock(focused: boolean) {
  const revision = useDeviceClockRevision();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!focused) return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const current = new Date();
      setNow(current);
      timer = setTimeout(tick, 60_000 - current.getTime() % 60_000);
    };
    if (AppState.currentState === 'active') tick();
    const subscription = AppState.addEventListener('change', state => {
      clearTimeout(timer);
      if (state === 'active') tick();
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [focused, revision]);
  return now;
}

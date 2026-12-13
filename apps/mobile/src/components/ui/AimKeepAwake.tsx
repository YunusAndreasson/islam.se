import { useKeepAwake } from 'expo-keep-awake';

// Mount only while a visible instrument has a heading. Reading the surrounding
// information or covering the instrument should restore the normal sleep timer.
export function AimKeepAwake() {
  useKeepAwake();
  return null;
}

// One cue per meaningful change. The four classes referenced by controls are
// 1. Success for a confirmed outcome or a new lock on the active aiming screen.
// 2. Warning for a failed or refused action the reader just requested.
// 3. Selection for discrete values, including intro steps, prayer crossings and Nu.
// 4. Light impact for map features and immediate commands. Custom switch rows and
//    the dock use toggle. The timeline uses grab on contact and release after a drag.
// Keep navigation, dismissals, disclosures, passive updates and unchanged values quiet.
// Native controls own their feedback. Only a separate custom row press needs a toggle.
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

// Gesture callbacks run outside React. SettingsProvider opens this gate after hydration.
let enabled = false;

export function setHapticsEnabled(value: boolean): void {
  enabled = value;
}

type Cue = 'selection' | 'light' | 'on' | 'off' | 'grab' | 'release' | 'success' | 'warning';

// Expo's Android selection/impact/notification APIs use Vibrator waveforms. Stay on
// performHapticFeedback so system touch preferences and device tuning apply even on
// older phones. Expo rejects unsupported constants, so check the SDK before dispatch.
function androidEffect(cue: Cue, sdk: number): Haptics.AndroidHaptics {
  const H = Haptics.AndroidHaptics;
  switch (cue) {
    case 'selection': return sdk >= 34 ? H.Segment_Tick : H.Clock_Tick;
    case 'light': return H.Virtual_Key;
    case 'on': return sdk >= 34 ? H.Toggle_On : H.Virtual_Key;
    case 'off': return sdk >= 34 ? H.Toggle_Off : H.Virtual_Key;
    case 'grab': return sdk >= 30 ? H.Gesture_Start : H.Virtual_Key;
    case 'release': return sdk >= 30 ? H.Gesture_End : H.Virtual_Key;
    case 'success': return sdk >= 30 ? H.Confirm : H.Virtual_Key;
    case 'warning': return sdk >= 30 ? H.Reject : H.Long_Press;
  }
}

async function play(cue: Cue): Promise<void> {
  if (!enabled) return;
  if (Platform.OS === 'android') {
    return Haptics.performAndroidHapticsAsync(androidEffect(cue, Platform.Version));
  }
  if (Platform.OS !== 'ios') return;
  switch (cue) {
    case 'selection': return Haptics.selectionAsync();
    case 'success': return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    case 'warning': return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    case 'grab':
    case 'release':
    case 'on':
    case 'off':
    case 'light': return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }
}

function emit(cue: Cue): void {
  // A missing engine or failed native call must never interrupt the interaction.
  void play(cue).catch(() => {});
}

export function hapticSelection(): void { emit('selection'); }
export function hapticLight(): void { emit('light'); }
export function hapticToggle(on: boolean): void { emit(on ? 'on' : 'off'); }
export function hapticGrab(): void { emit('grab'); }
export function hapticRelease(): void { emit('release'); }
export function hapticSuccess(): void { emit('success'); }
export function hapticWarning(): void { emit('warning'); }

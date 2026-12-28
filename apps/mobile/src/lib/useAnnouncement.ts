// Says a status aloud on iOS when it appears or changes.
//
// Android reads `accessibilityLiveRegion` by itself. iOS has no such thing: React Native
// accepts the prop there and does nothing with it, so a status that changes under a VoiceOver
// reader's finger (a save that failed, a place that was not found) is never heard. Put this
// beside every live region; never call it for text a live region does not also hold on Android.
import { useEffect } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/** @param text What to say, or null to stay quiet. Spoken once per change. */
export function useAnnouncement(text: string | null | undefined) {
  useEffect(() => {
    // Queued: a status must not cut off the control the reader has just touched.
    if (Platform.OS === 'ios' && text) AccessibilityInfo.announceForAccessibilityWithOptions(text, { queue: true });
  }, [text]);
}

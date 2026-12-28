import { useEffect, useState } from 'react';

import { useAnnouncement } from '@/lib/useAnnouncement';

/** Longer than the cue lasts when the reader swings past it, short enough to act on. */
const STEADY_MS = 700;

/** {@link useAnnouncement} for a status a sensor drives. A brisk turn runs through several of
 *  them in a second, and VoiceOver would queue them all and still be reading them out after
 *  the reader had stopped, so only one that has stood still is said. */
export function useSteadyAnnouncement(text: string | null) {
  const [steady, setSteady] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSteady(text), STEADY_MS);
    return () => clearTimeout(timer);
  }, [text]);
  useAnnouncement(steady);
}

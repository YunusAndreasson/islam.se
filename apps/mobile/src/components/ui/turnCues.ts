// The live region announces the direction alone. The readout combines the
// lowercase form with a degree count when a reader focuses it.
import type { TurnDir } from '@/lib/aim';
import type { IconName } from './Icon';

export const TURN_CUES: Record<TurnDir, { icon: IconName; text: string; spoken: string }> = {
  right: { icon: 'rotateRight', text: 'Vrid åt höger', spoken: 'vrid åt höger' },
  left: { icon: 'rotateLeft', text: 'Vrid åt vänster', spoken: 'vrid åt vänster' },
  // The opposite arrow is drawn on the other side of the number.
  around: { icon: 'rotateLeft', text: 'Vänd dig om', spoken: 'vänd dig om' },
};

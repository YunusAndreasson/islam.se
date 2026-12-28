import { SCRUB_RADIUS } from '@/lib/map/scrub-grab';
import { type } from '@/theme/tokens';

// The track centre is 16 dp above the ruler. Leave a full grab radius above it.
export const TRACK_BAND_H = SCRUB_RADIUS + 16;
/** Air between the summary and the track band. */
export const DOCK_HERO_GAP = 2;
/** The footer's inset from the card's bottom edge. */
export const DOCK_FOOTER_PAD = 6;

export function dockMetrics(fontScale: number) {
  const scale = Math.max(1, fontScale);
  // The full-width grip and preview caption share one line. Keep the same
  // height in both modes so scrubbing never moves the card or the map.
  const handle = Math.max(28, Math.ceil(type.caption.lineHeight * scale) + 6);
  // Enlarged text gives the prayer and countdown separate lines. The camera
  // uses this same reservation, so the timeline stays clear of map content.
  const hero = Math.ceil((fontScale > 1.3 ? 60 : 42) * scale);
  const ruler = Math.ceil(14 * scale);
  return {
    handle,
    hero,
    ruler,
    collapsed: handle + hero + DOCK_HERO_GAP + TRACK_BAND_H + ruler + DOCK_FOOTER_PAD,
  };
}

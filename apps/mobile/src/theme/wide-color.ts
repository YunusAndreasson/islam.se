/**
 * Canonical copy: ~/Work/assistant/templates/wide-color.ts (same code in every app that needs it).
 *
 * On iOS React Native draws this app's colours in Display P3 (`plugins/with-display-p3.js`): the
 * palette's numbers are read in the wider space, which makes an accent richer and leaves a grey
 * as it was. Skia, SwiftUI (Expo UI), SF Symbols and glass read a hex themselves, as sRGB. Given
 * the palette's own hex they would paint a duller colour than the text or button beside them, so
 * they are given the sRGB hex that looks the same.
 *
 * A colour outside sRGB is clipped to its edge, a difference too small to see beside the original.
 */
import { Platform } from 'react-native';

type Channels = [r: number, g: number, b: number];

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/** The colour that P3 `channels` (0–1) name, as sRGB channels (0–1, clipped). */
function p3ToSrgb(channels: Channels): Channels {
  const [r, g, b] = channels.map(toLinear) as Channels;
  const linear: Channels = [
    1.2249401763 * r - 0.2249401763 * g,
    -0.0420569547 * r + 1.0420569547 * g,
    -0.0196375546 * r - 0.0786360456 * g + 1.0982736001 * b,
  ];
  return linear.map((c) => Math.min(1, Math.max(0, toGamma(Math.min(1, Math.max(0, c)))))) as Channels;
}

const HEX = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i;
const SHORT_HEX = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i;
const RGB = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(,[^)]*)?\)$/i;

/** `color` read as P3 and written as sRGB. Hex stays hex, `rgba()` stays `rgba()`, alpha is kept. */
export function srgbTwin(color: string): string {
  const long = color.replace(SHORT_HEX, '#$1$1$2$2$3$3');
  const hex = HEX.exec(long);
  if (hex) {
    const n = parseInt(hex[1] ?? '', 16);
    const twin = p3ToSrgb([(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]);
    return `#${twin.map((c) => Math.round(c * 255).toString(16).padStart(2, '0')).join('')}${hex[2] ?? ''}`;
  }
  const rgb = RGB.exec(color);
  if (rgb) {
    const twin = p3ToSrgb([Number(rgb[1]) / 255, Number(rgb[2]) / 255, Number(rgb[3]) / 255]);
    const [r, g, b] = twin.map((c) => Math.round(c * 255));
    return rgb[4] ? `rgba(${r},${g},${b}${rgb[4]})` : `rgb(${r},${g},${b})`;
  }
  return color;
}

const twins = new Map<string, string>();

/** What to give a painter that reads `color` as sRGB, so it matches React Native's own drawing. */
export function canvasColor(color: string): string {
  if (Platform.OS !== 'ios') return color;
  let twin = twins.get(color);
  if (twin === undefined) {
    twin = srgbTwin(color);
    twins.set(color, twin);
  }
  return twin;
}

const palettes = new WeakMap<object, object>();

/** {@link canvasColor} for a whole flat palette. One result per palette, so it is a stable prop. */
export function canvasPalette<T extends Readonly<Record<string, string>>>(palette: T): T {
  if (Platform.OS !== 'ios') return palette;
  let twin = palettes.get(palette) as T | undefined;
  if (!twin) {
    twin = Object.fromEntries(Object.entries(palette).map(([key, color]) => [key, canvasColor(color)])) as T;
    palettes.set(palette, twin);
  }
  return twin;
}

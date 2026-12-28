// The map's warm horizon and cool dawn, compressed to keep time legible
// across both stops. The last colour is reserved for the solar disc.
export const skies = [
  { label: 'Dagsljus', light: ['#badbec', '#fff4da', '#cf801a'], dark: ['#163657', '#344451', '#ffe8a6'] },
  { label: 'Gryning', light: ['#c5c9eb', '#ffe2cd', '#cd7848'], dark: ['#232747', '#493952', '#f9bd9a'] },
  { label: 'Skymning', light: ['#efbbc1', '#ffedca', '#c86035'], dark: ['#332540', '#613334', '#ffb478'] },
  { label: 'Natt', light: ['#b5c3e1', '#e4e6f4', '#536ca4'], dark: ['#10172e', '#24345b', '#c7d7ff'] },
  { label: 'Soluppgång', light: ['#f3d9b8', '#fff3d4', '#e98c22'], dark: ['#2b2c47', '#57412d', '#ffde8e'] },
  { label: 'Solnedgång', light: ['#f5bc9b', '#ffefce', '#d75728'], dark: ['#40273d', '#613628', '#ffcf7e'] },
] as const;

/** The widget's own text colours. The serialized iOS layout and PrayerWidgetViews.kt repeat them. */
export const widgetInk = {
  light: { ink: '#191821', muted: '#403743', brass: '#633b13' },
  dark: { ink: '#fff5e3', muted: '#e5dfdf', brass: '#ffda92' },
} as const;

/** The ground behind the prayer whose time it is, as #rrggbbaa. The serialized iOS layout and
 *  the Android drawables repeat these two; sky.test.ts holds all of them together. */
export const currentFill = { light: '#1918212e', dark: '#ffffff29' } as const;

export function skyAt(altitude: number, rising: boolean) {
  if (altitude < -12) return skies[3];
  if (altitude < -2) return skies[rising ? 1 : 2];
  if (altitude < 4) return skies[rising ? 4 : 5];
  return skies[0];
}

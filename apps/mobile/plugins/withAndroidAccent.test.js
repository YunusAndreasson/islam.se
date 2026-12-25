const { expect, it } = require('@jest/globals');

const { darkPalette, lightPalette } = require('../src/theme/tokens');
const { ACCENT, setColor, useAccent } = require('./withAndroidAccent');

it('gives Android the accent of the app’s own two palettes', () => {
  expect(ACCENT).toEqual({ light: lightPalette.accent, dark: darkPalette.accent });
});

it('sets the colour and has the app’s theme use it, once however often it runs', () => {
  let colors = { resources: {} };
  let styles = { resources: { style: [{ $: { name: 'AppTheme', parent: 'Theme.AppCompat.DayNight.NoActionBar' }, item: [] }] } };
  for (let run = 0; run < 2; run++) {
    colors = setColor(colors, ACCENT.light);
    styles = useAccent(styles);
  }
  expect(colors.resources.color).toEqual([{ $: { name: 'colorAccent' }, _: ACCENT.light }]);
  expect(styles.resources.style[0].item).toEqual([{ $: { name: 'colorAccent' }, _: '@color/colorAccent' }]);
});

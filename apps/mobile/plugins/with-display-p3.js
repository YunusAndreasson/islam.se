// Canonical copy: ~/Work/assistant/templates/with-display-p3.js (byte-identical in every app).
//
// iOS draws the app's colours in Display P3, the gamut of every iPhone screen since the 7.
//
// React Native reads a colour as sRGB unless the app's delegate names another space
// (`RCTUIConfiguratorProtocol.defaultColorSpace`). Read as P3, the same numbers keep their
// lightness and their greys and gain 10–30% chroma, so an accent is richer and a neutral or a
// paper stays what it was. It is one switch for every view, text, border and SVG.
//
// Painters that read a hex themselves (Skia, SwiftUI through Expo UI, SF Symbols, glass) still
// read sRGB: hand them `canvasColor()` (wide-color.ts), or they sit a shade duller than the view
// beside them. Android has no such switch: React Native keeps a view's colour as an sRGB int there.
const { withAppDelegate } = require('expo/config-plugins');

const ANCHOR = '  // Extension point for config-plugins\n';
const OVERRIDE = `
  // with-display-p3: colours are Display P3.
  override func defaultColorSpace() -> RCTColorSpace {
    .displayP3
  }
`;

/** The Swift AppDelegate with the colour space set. Idempotent; throws if the template has moved. */
function setDisplayP3(source) {
  if (source.includes('func defaultColorSpace()')) return source;
  if (!source.includes(ANCHOR)) {
    throw new Error('with-display-p3: no "Extension point for config-plugins" in AppDelegate.swift. Update the anchor.');
  }
  return source.replace(ANCHOR, ANCHOR + OVERRIDE);
}

module.exports = function withDisplayP3(config) {
  return withAppDelegate(config, (mod) => {
    if (mod.modResults.language !== 'swift') throw new Error('with-display-p3 expects a Swift AppDelegate.');
    mod.modResults.contents = setDisplayP3(mod.modResults.contents);
    return mod;
  });
};
module.exports.setDisplayP3 = setDisplayP3;

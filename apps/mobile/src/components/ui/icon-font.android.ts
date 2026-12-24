// Android renders a symbol as a glyph in a font that has to load before it can draw anything:
// SymbolView shows an empty box until then, so without this the chrome pops in a frame or two
// after the first screen. Loading at MODULE scope means it starts when Icon is first imported,
// well before the splash gate lets the real screen through (lib/splash). expo-font dedupes by
// family name and shares the in-flight promise, so SymbolView's own load resolves against this
// one rather than racing it. Fire-and-forget: a failed icon font is a blank glyph, never a
// blank app.
import { loadAsync } from 'expo-font';
import materialSymbolsRegular from 'expo-symbols/androidWeights/regular';

void loadAsync({ [materialSymbolsRegular.name]: materialSymbolsRegular.font }).catch(() => {});

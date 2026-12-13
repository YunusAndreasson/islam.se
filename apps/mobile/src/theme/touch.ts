import { Platform } from 'react-native';

// Target size in logical units. The glyph inside can stay small.
export const touchTarget = Platform.OS === 'android' ? 48 : 44;

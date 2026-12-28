import { expect, it } from '@jest/globals';

import { formatCoords } from './coordinates';

it.each([
  [55.6, 13, '55,60° N, 13,00° O'],
  [75, -35.126, '75,00° N, 35,13° V'],
  [-33.87, 151.21, '33,87° S, 151,21° O'],
])('writes %d, %d the Swedish way', (latitude, longitude, text) => {
  expect(formatCoords({ latitude, longitude })).toBe(text);
});

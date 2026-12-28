import { HOUR, type Forecast, type Weather } from './forecast';

/**
 * What the air feels like in wind, in whole degrees — or nothing, when the thermometer
 * already says it.
 *
 * SMHI's wind chill (the JAG/TI index with the wind in m/s at ten metres). It is only
 * defined in cold air that moves: at or below +10° and from 2 m/s. No heat index: this
 * forecast carries no humidity, and a Swedish summer rarely needs one.
 */
export function feelsLike({ temperature, wind }: Pick<Weather, 'temperature' | 'wind'>) {
  if (wind === undefined || wind < 2 || temperature > 10) return;
  const v = wind ** 0.16;
  const felt = Math.round(13.12 + 0.6215 * temperature - 13.956 * v + 0.4867 * temperature * v);
  // A degree either way is inside the rounding of both numbers.
  return temperature - felt >= 2 ? felt : undefined;
}

// "O" for east, as SMHI and Swedish charts write it (see MoonDial's cardinals).
const POINTS = ['N', 'NO', 'O', 'SO', 'S', 'SV', 'V', 'NV'];
const SPOKEN = ['nordlig', 'nordostlig', 'ostlig', 'sydostlig', 'sydlig', 'sydvästlig', 'västlig', 'nordvästlig'];
const eighth = (direction: number) => Math.round(direction / 45) % 8;

/** Where the wind comes FROM, the way a forecast names it. */
export const compassPoint = (direction: number) => POINTS[eighth(direction)]!;
export const spokenWind = (direction: number) => SPOKEN[eighth(direction)]! + ' vind';

/** Lowest and highest temperature of the hours the forecast has between two instants. */
export function range(forecast: NonNullable<Forecast>, from: number, until: number) {
  let low = Infinity;
  let high = -Infinity;
  for (let at = from; at <= until; at = Math.floor(at / HOUR + 1) * HOUR) {
    const w = forecast.at(at);
    if (!w) continue;
    low = Math.min(low, w.temperature);
    high = Math.max(high, w.temperature);
  }
  return Number.isFinite(low) ? { low, high } : undefined;
}

// The sentences the weather screen speaks. Each one says something the numbers beside it
// do not: when the rain starts, whether the walk stays dry, what happens between two
// prayers. They state the forecast and nothing it cannot know — never "halt", never
// "ta paraply".
import { formatTime } from '@/lib/prayer-times';
import { HOUR, phenomena, severity, signed, type Forecast, type Weather } from './forecast';

type Local = NonNullable<Forecast>;

const NBSP = '\u00a0';
const wet = (w?: Weather) => !!w && severity(w) >= 2;
const clock = (at: number) => formatTime(new Date(at));

/** The noun for what is falling, as a sentence opens with it. */
function fallingName(w: Weather) {
  const p = phenomena(w.code);
  if (p.thunder) return 'Åska';
  return p.falling === 'snow' ? 'Snöfall' : p.falling === 'sleet' ? 'Snöblandat regn' : 'Regn';
}

/** The next full hours after `from`, as far as the forecast reaches. */
/** Gusts worth a sentence of their own. */
const GUSTY = 15;

function hours(forecast: Local, from: number, count: number) {
  const first = Math.floor(from / HOUR + 1) * HOUR;
  return Array.from({ length: count }, (_, i) => first + i * HOUR)
    .map(at => ({ at, weather: forecast.at(at) }))
    .filter((s): s is { at: number; weather: Weather } => !!s.weather);
}

/**
 * One line about what changes next, or nothing when nothing does.
 *
 * In order: rain that starts or stops, then gusts worth naming, then a real change in
 * temperature. A dry, still, steady afternoon gets no sentence, on purpose.
 */
export function ahead(forecast: Local, now: number): string | undefined {
  const current = forecast.at(now);
  if (!current) return;
  const next = hours(forecast, now, 12);
  if (!next.length) return;
  if (wet(current)) {
    // One dry hour inside a shower is not the end of it.
    const dry = next.findIndex(({ weather }, i) => !wet(weather) && !wet(next[i + 1]?.weather));
    // The condition above this line already names what is falling; this says only how long.
    return dry < 0 ? 'Håller i sig de närmaste timmarna' : 'Uppehåll från ' + clock(next[dry]!.at - HOUR);
  }
  const starts = next.find(({ weather }) => wet(weather));
  // An interval is labelled by its end, so the rain begins the hour before.
  if (starts) return fallingName(starts.weather) + ' från ' + clock(starts.at - HOUR);
  // ⚠️ The readings under the scene already print the gusts of this hour. A line here that
  // only repeated that figure would be the screen saying one thing twice, so wind earns a
  // sentence for what it is ABOUT to do: rise well past what is blowing now, or die down.
  const blowing = current.gust ?? 0;
  const soon = next.slice(0, 6);
  const peak = soon.reduce((a, b) => ((b.weather.gust ?? 0) > (a.weather.gust ?? 0) ? b : a));
  const top = peak.weather.gust ?? 0;
  if (top >= GUSTY && top >= blowing + 3) return 'Vindbyar upp till ' + top + NBSP + 'm/s vid ' + clock(peak.at);
  if (blowing >= GUSTY) {
    // One calmer hour in a gale is not the end of it, as with a shower above.
    const calm = next.findIndex(({ weather }, i) =>
      (weather.gust ?? 0) < GUSTY && (next[i + 1]?.weather.gust ?? 0) < GUSTY);
    if (calm >= 0) return 'Vinden mojnar från ' + clock(next[calm]!.at - HOUR);
  }
  const coldest = next.reduce((a, b) => (b.weather.temperature < a.weather.temperature ? b : a));
  const warmest = next.reduce((a, b) => (b.weather.temperature > a.weather.temperature ? b : a));
  const fall = current.temperature - coldest.weather.temperature;
  const rise = warmest.weather.temperature - current.temperature;
  if (fall >= 4 && fall >= rise) return 'Ner mot ' + signed(coldest.weather.temperature) + ' vid ' + clock(coldest.at);
  if (rise >= 4) return 'Upp mot ' + signed(warmest.weather.temperature) + ' vid ' + clock(warmest.at);
  return undefined;
}

/**
 * The half hour before a prayer, in one line.
 *
 * `from` is when the reader sets out — now, if the prayer is closer than half an hour.
 */
export function walk(forecast: Local, time: number, from = time - HOUR / 2): string | undefined {
  const arrival = forecast.at(time);
  if (!arrival || from > time) return;
  const departure = forecast.at(Math.min(Math.max(from, time - HOUR / 2) + 1, time)) ?? arrival;
  const leaving = wet(departure);
  const arriving = wet(arrival);
  if (leaving && arriving) return fallingName(severity(departure) > severity(arrival) ? departure : arrival) + ' hela vägen';
  if (leaving) return fallingName(departure) + ' på vägen, uppehåll vid bönen';
  if (arriving) return fallingName(arrival) + ' lagom till bönen';
  const gust = Math.max(departure.gust ?? 0, arrival.gust ?? 0);
  return gust >= GUSTY ? 'Uppehåll, men byar upp till ' + gust + NBSP + 'm/s' : 'Uppehåll hela vägen';
}

/**
 * Precipitation that falls between two prayers and is over before the second — the part
 * of the day a list of prayer rows would otherwise hide.
 */
export function between(forecast: Local, earlier: number, later: number): string | undefined {
  if (wet(forecast.at(earlier)) || wet(forecast.at(later))) return;
  const inside = hours(forecast, earlier, 24).filter(({ at, weather }) => at < later && wet(weather));
  if (!inside.length) return;
  // Thunder outranks any amount of rain; the amount only decides between equals.
  const heaviest = inside.reduce((a, b) => ((severity(b.weather) - severity(a.weather)
    || (b.weather.amount ?? 0) - (a.weather.amount ?? 0)) > 0 ? b : a));
  return fallingName(heaviest.weather) + ' ' + clock(inside[0]!.at - HOUR) + '–' + clock(inside[inside.length - 1]!.at);
}

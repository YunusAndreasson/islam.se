import { describe, expect, it, jest } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';

import type { ArrivalRehearsal } from '../useArrivalRehearsal';
import { LineBeat } from './LineBeat';

const AT = new Date('2026-12-20T15:33:00+01:00').getTime();
const rehearsal = (over: Partial<ArrivalRehearsal>) =>
  ({ phase: 'arrived', lead: 0, glide: { get: () => 0 }, moves: true, replay: jest.fn(), ...over }) as unknown as ArrivalRehearsal;
const beat = (r: ArrivalRehearsal, drawn = true) => (
  <LineBeat prayer={{ key: 'maghrib', at: AT, nextDay: false }} town="Göteborg" rehearsal={r} drawn={drawn}
    now={AT - 30 * 60_000} todayStart={AT - 15.55 * 3_600_000} method="Diyanet" onMethod={jest.fn()} onNext={jest.fn()} />
);

describe('the line beat', () => {
  it('offers the playback again once it has arrived', async () => {
    await render(beat(rehearsal({})));
    expect(screen.getByRole('header', { name: /^När linjen når Göteborg börjar\sMaghrib\.$/ })).toBeTruthy();
    expect(screen.getByLabelText('Visa igen')).toBeTruthy();
  });

  it('offers nothing to play again while the minutes are still being played', async () => {
    await render(beat(rehearsal({ phase: 'playing' })));
    expect(screen.queryByLabelText('Visa igen')).toBeNull();
  });

  // Reduce Motion: the map stands at the prayer's instant and there is no playback. A button
  // that says »Visa igen« and does nothing is worse than none.
  it('offers no replay of a still', async () => {
    await render(beat(rehearsal({ moves: false })));
    expect(screen.getByRole('header', { name: /^När linjen når Göteborg/ })).toBeTruthy();
    expect(screen.queryByLabelText('Visa igen')).toBeNull();
  });

  it('speaks in general terms, with no replay, where the line does not reach the town', async () => {
    await render(beat(rehearsal({}), false));
    expect(screen.getByRole('header', { name: /^Varje linje på kartan är en bön\./ })).toBeTruthy();
    expect(screen.queryByLabelText('Visa igen')).toBeNull();
    expect(screen.getByText('15:33')).toBeTruthy();
  });
});

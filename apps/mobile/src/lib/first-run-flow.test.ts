// The first run's order, and where a relaunch puts the reader back.
//
// The second half is the part with consequences: a reader who has chosen a town and is then
// sent to the start again is asked where they live twice, and one who has NOT chosen a town
// and is sent ahead is shown reminders for a place they never picked.
import { beforeEach, describe, expect, it } from '@jest/globals';

import { BEATS, beatAfter, beatBefore, beatIndex, clearBeat, openingBeat, readBeat, saveBeat } from './first-run-flow';
import { storage } from './storage';

describe('the order of the beats', () => {
  it('is place, line, reminders, widget', () => {
    expect([...BEATS]).toEqual(['place', 'line', 'reminders', 'widget']);
    expect(BEATS.map(beatIndex)).toEqual([0, 1, 2, 3]);
  });

  it('steps forward to the end and no further', () => {
    expect(beatAfter('place')).toBe('line');
    expect(beatAfter('line')).toBe('reminders');
    expect(beatAfter('reminders')).toBe('widget');
    expect(beatAfter('widget')).toBeNull();
  });

  it('steps back to the start and no further', () => {
    expect(beatBefore('widget')).toBe('reminders');
    expect(beatBefore('reminders')).toBe('line');
    expect(beatBefore('line')).toBe('place');
    expect(beatBefore('place')).toBeNull();
  });
});

describe('where a launch opens', () => {
  it('starts at the place when none has been chosen, whatever was stored', () => {
    expect(openingBeat(null, false, false)).toBe('place');
    expect(openingBeat('widget', false, false)).toBe('place');
  });

  it('starts a replay at the place even though the reader has one', () => {
    expect(openingBeat('reminders', true, true)).toBe('place');
  });

  it('returns an interrupted reader to the beat they were on', () => {
    expect(openingBeat('reminders', true, false)).toBe('reminders');
    expect(openingBeat('widget', true, false)).toBe('widget');
  });

  it('shows the line to a reader who chose a place and got no further', () => {
    // The stored beat is written on arrival at a beat, so a kill between the settings
    // write and that write leaves 'place' (or nothing) beside a chosen town.
    expect(openingBeat('place', true, false)).toBe('line');
    expect(openingBeat(null, true, false)).toBe('line');
  });

  it('does not trust a value it does not know', () => {
    expect(openingBeat('summary', true, false)).toBe('line');
    expect(openingBeat(3, true, false)).toBe('line');
  });
});

describe('the stored beat', () => {
  beforeEach(async () => { clearBeat(); await readBeat(); });

  it('reads back what was saved last', async () => {
    saveBeat('line');
    saveBeat('reminders');
    expect(await readBeat()).toBe('reminders');
  });

  it('is gone once cleared', async () => {
    saveBeat('widget');
    clearBeat();
    expect(await readBeat()).toBeNull();
  });

  it('ignores a record that is not a beat', async () => {
    await storage.setItem('firstRunBeat:v1', 'alarm');
    expect(await readBeat()).toBeNull();
  });
});

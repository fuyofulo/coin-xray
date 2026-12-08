import { describe, expect, it } from 'vitest';
import { snapsFromRows } from './store';

describe('snapsFromRows', () => {
  it('starts from the base, adds one snapshot per change time, ends at the last read', () => {
    const snaps = snapsFromRows(
      [{ owner: 'A', amount: 100 }, { owner: 'B', amount: 50 }],
      [
        { owner: 'A', t: 20, amount: 80 },
        { owner: 'C', t: 20, amount: 10 },
        { owner: 'B', t: 30, amount: -1 }, // stopped watching B
      ],
      10,
      40,
    );
    expect(snaps.map((s) => s.t)).toEqual([10, 20, 30, 40]);
    expect(snaps[0].bal).toEqual({ A: 100, B: 50 });
    expect(snaps[1].bal).toEqual({ A: 80, B: 50, C: 10 });
    expect(snaps[2].bal).toEqual({ A: 80, C: 10 });
    expect(snaps[3].bal).toEqual({ A: 80, C: 10 });
  });

  it('folds changes at the start time into the first snapshot', () => {
    const snaps = snapsFromRows([], [{ owner: 'A', t: 5, amount: 1 }, { owner: 'B', t: 5, amount: 2 }], 5, 5);
    expect(snaps).toEqual([{ t: 5, bal: { A: 1, B: 2 } }]);
  });
});

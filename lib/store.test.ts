import { describe, expect, it } from 'vitest';
import { letGo, snapsFromRows } from './store';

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

describe('letGo', () => {
  const top = (t: string) => t.startsWith('TOP');
  it('counts plain selling in full', () => {
    const r = letGo([{ t: 1, owner: 'a', tag: 'TOP1', delta_pct: -1 }, { t: 2, owner: 'b', tag: 'TOP2', delta_pct: -0.5 }], top);
    expect(r.pct).toBeCloseTo(1.5);
    expect(r.wallets).toBe(2);
  });
  it('does not count tokens gathered into another watched wallet in the same read', () => {
    const es = Array.from({ length: 15 }, (_, i) => ({ t: 5, owner: `w${i}`, tag: `TOP${i + 2}`, delta_pct: -0.52 }));
    es.push({ t: 5, owner: 'big', tag: 'TOP1', delta_pct: 7.8 });
    expect(letGo(es, top).pct).toBe(0);
  });
  it('counts only the part that left when inflow is smaller', () => {
    const r = letGo([{ t: 1, owner: 'a', tag: 'BUNDLE', delta_pct: -2 }, { t: 1, owner: 'b', tag: 'TOP1', delta_pct: 0.5 }], (t) => t === 'BUNDLE');
    expect(r.pct).toBeCloseTo(1.5);
  });
});

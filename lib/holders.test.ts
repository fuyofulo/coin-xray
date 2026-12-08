import { describe, expect, it } from 'vitest';
import { dropIfSold, holderSignals, snapAt, type HolderInput } from './holders';
import type { LaunchState, Snap, Trade } from './types';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 9, 1, 0, 0);
const S = 1_000_000_000;
const M = 1_000_000; // 0.1% of supply
const at = (min: number, bal: Record<string, number>): Snap => ({ t: T0 + min * MIN, bal });

const launch: LaunchState = {
  state: 'ready',
  launch: {
    t0: T0 - 60 * MIN, creator: 'DEV', creatorAccounts: ['devAcc'], creatorBoughtPct: 5, curve: 'CURVE', windowS: 10, txs: 4,
    wallets: [
      { owner: 'B1', accounts: ['b1'], boughtPct: 4 },
      { owner: 'B2', accounts: ['b2'], boughtPct: 3 },
    ],
  },
};

const input = (snaps: Snap[], over: Partial<HolderInput> = {}): HolderInput => ({
  now: T0 + 20 * MIN, supply: S, snaps, exclude: ['POOL', 'CURVE'], poolTokens: 300 * M * 10, dev: 'DEV', launch, trades: [], ...over,
});

describe('holderSignals', () => {
  // A at 5%, B1 bundle 4% → 0, DEV 5% → 2%, POOL never counted.
  const snaps = [
    at(0, { POOL: 300e6, A: 50e6, B1: 40e6, B2: 30e6, DEV: 50e6, C: 10e6 }),
    at(10, { POOL: 300e6, A: 50e6, B1: 40e6, B2: 30e6, DEV: 50e6, C: 10e6 }),
    at(16, { POOL: 340e6, A: 50e6, B1: 0, B2: 30e6, DEV: 20e6, C: 10e6 }),
    at(20, { POOL: 340e6, A: 50e6, B1: 0, B2: 30e6, DEV: 20e6, C: 10e6 }),
  ];
  const x = holderSignals(input(snaps))!;

  it('ranks wallets without pools', () => {
    expect(x.top.map((r) => r.address)).toEqual(['A', 'B2', 'DEV', 'C']);
    expect(x.biggest?.address).toBe('A');
    expect(x.biggest?.pct).toBeCloseTo(5);
  });

  it('measures what the top 10 of 5 and 15 minutes ago let go', () => {
    // 5 min ago (t=15 → snap at 10): B1 -40M, DEV -30M
    expect(x.top10.out5m).toBeCloseTo(7);
    expect(x.top10.sellers5m).toBe(2);
    expect(x.top10.d5m).toBeCloseTo(-7);
    expect(x.top10.out15m).toBeCloseTo(7); // base at t=0 (≤ t=5)
  });

  it('follows the launch bundle and the dev', () => {
    expect(x.bundle).toMatchObject({ wallets: 2, soldOut: 1, sellers5m: 1 });
    expect(x.bundle!.boughtPct).toBeCloseTo(7);
    expect(x.bundle!.holdPct).toBeCloseTo(3);
    expect(x.bundle!.d5m).toBeCloseTo(-4);
    expect(x.dev).toMatchObject({ address: 'DEV', boughtPct: 5 });
    expect(x.dev!.pct).toBeCloseTo(2);
    expect(x.dev!.d15m).toBeCloseTo(-3);
  });

  it('lists moves newest first, tells sold from sent by trades', () => {
    const trades: Trade[] = [{ t: T0 + 15 * MIN, wallet: 'B1', side: 'sell', tokens: 40e6, usd: 100, priceUsd: 0, tx: 'x', pool: 'POOL' }];
    const y = holderSignals(input(snaps, { trades }))!;
    expect(y.moves.map((m) => [m.address, m.how, m.all, Math.round(m.deltaPct)])).toEqual([
      ['B1', 'sold', true, -4],
      ['DEV', 'sent', false, -3],
    ]);
    expect(y.moves[0].tag).toBe('BUNDLE');
    expect(y.moves[1].tag).toBe('DEV');
  });

  it('joins a sale spread over consecutive snapshots into one move', () => {
    const s = [at(0, { A: 50e6 }), at(1, { A: 40e6 }), at(2, { A: 30e6 }), at(3, { A: 29.9e6 }), at(4, { A: 29.9e6 })];
    const y = holderSignals(input(s, { now: T0 + 5 * MIN, launch: { state: 'reading' } }))!;
    expect(y.moves).toHaveLength(1);
    expect(y.moves[0].deltaPct).toBeCloseTo(-2.01);
  });

  it('leaves changes empty until we have watched long enough', () => {
    const y = holderSignals(input([at(18, { A: 50e6 }), at(20, { A: 40e6 })]))!;
    expect(y.top10.d5m).toBeNull();
    expect(y.biggest?.d15m).toBeNull();
    expect(y.watchingMs).toBe(2 * MIN);
  });

  it('returns null with no snapshot', () => {
    expect(holderSignals(input([]))).toBeNull();
  });
});

describe('helpers', () => {
  it('snapAt picks the latest snapshot at or before t', () => {
    const s = [at(0, {}), at(5, {}), at(10, {})];
    expect(snapAt(s, T0 + 7 * MIN)?.t).toBe(T0 + 5 * MIN);
    expect(snapAt(s, T0 - 1)).toBeNull();
  });
  it('dropIfSold follows x·y = k', () => {
    expect(dropIfSold(100, 100)).toBeCloseTo(75); // pool doubles → price ×¼
    expect(dropIfSold(0, 100)).toBeNull();
    expect(dropIfSold(5, null)).toBeNull();
  });
});

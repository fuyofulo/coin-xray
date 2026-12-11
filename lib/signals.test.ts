import { describe, expect, it } from 'vitest';
import { computeXray, markLabel } from './signals';
import { mergeTrades, tradeFromRest, tradeFromStream } from './normalize';
import type { ChainSignals, Trade, XrayInput } from './types';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 8, 13, 0, 0);
const S = 1_000_000_000;
let n = 0;
const tr = (min: number, wallet: string, side: 'buy' | 'sell', tokens: number, priceUsd = 0.0001): Trade => ({
  t: T0 + min * MIN, wallet, side, tokens, usd: tokens * priceUsd, priceUsd, tx: `tx${n++}`, pool: 'P',
});

const base = (trades: Trade[], over: Partial<XrayInput> = {}): XrayInput => ({
  now: T0 + 30 * MIN,
  supply: S,
  dev: 'DEV',
  poolTokens: 400_000_000,
  poolAddresses: [],
  holders: [],
  holderCount: 600,
  holderCountAgo15m: 520,
  trades,
  ...over,
});

describe('computeXray', () => {
  it('splits supply into groups that add to 100', () => {
    const trades = [
      tr(0, 'DEV', 'buy', 50_000_000),
      tr(0.1, 'A', 'buy', 100_000_000),
      tr(0.2, 'B', 'buy', 50_000_000),
      tr(20, 'C', 'buy', 30_000_000),
    ];
    const x = computeXray(base(trades, { launchBuyers: 2 }));
    const g = Object.fromEntries(x.groups.map((g) => [g.key, g.pct]));
    expect(g.pool).toBeCloseTo(40);
    expect(g.dev).toBeCloseTo(5);
    expect(g.launch).toBeCloseTo(15);
    expect(g.pool + g.dev + g.launch + g.top + g.rest).toBeCloseTo(100);
    expect(x.launchBuyerWallets).toEqual(['A', 'B']);
  });

  it('dev is never a launch buyer and dev selling shows on the chart', () => {
    const trades = [tr(0, 'DEV', 'buy', 46_000_000), tr(0.5, 'A', 'buy', 10_000_000), tr(12, 'DEV', 'sell', 46_000_000)];
    const x = computeXray(base(trades));
    expect(x.launchBuyerWallets).toEqual(['A']);
    expect(x.tiles.devHoldPct).toBeCloseTo(0);
    expect(x.marks).toHaveLength(1);
    expect(x.marks[0].label).toBe('DEV -4.6%');
    expect(x.marks[0].minute).toBe(12);
  });

  it('window changes add to zero and follow the trades', () => {
    const trades = [tr(0, 'A', 'buy', 100_000_000), tr(26, 'A', 'sell', 40_000_000), tr(28, 'Z', 'buy', 10_000_000)];
    const x = computeXray(base(trades, { launchBuyers: 1 }));
    const d5 = Object.fromEntries(x.groups.map((g) => [g.key, g.d5m]));
    expect(d5.launch).toBeCloseTo(-4);
    expect(d5.rest).toBeCloseTo(1);
    expect(d5.pool).toBeCloseTo(3);
    expect(x.groups.reduce((s, g) => s + g.d15m, 0)).toBeCloseTo(0);
    // pro-rata: launch lost 4, rest gained 1 and pool 3
    const f = Object.fromEntries(x.flows15m.map((f) => [`${f.from}>${f.to}`, f.pct]));
    expect(f['launch>pool']).toBeCloseTo(3);
    expect(f['launch>rest']).toBeCloseTo(1);
  });

  it('uses real holder balances over trade balances and spots the pool among holders', () => {
    const trades = [tr(0, 'A', 'buy', 10_000_000), tr(1, 'B', 'buy', 20_000_000)];
    const holders = [
      { address: 'POOLOWNER', amount: 400_000_000, pct: 40 },
      { address: 'B', amount: 25_000_000, pct: 2.5 }, // got 5m more by transfer
      { address: 'A', amount: 10_000_000, pct: 1 },
    ];
    const x = computeXray(base(trades, { holders, launchBuyers: 1 }));
    expect(x.topHolders.map((h) => h.address)).toEqual(['B', 'A']);
    expect(x.topHolders[1].tag).toBe('LB#1');
    const g = Object.fromEntries(x.groups.map((g) => [g.key, g.pct]));
    expect(g.top).toBeCloseTo(2.5);
    expect(g.launch).toBeCloseTo(1);
  });

  it('top holders selling within a minute become one marker', () => {
    const holders = [
      { address: 'X', amount: 30_000_000, pct: 3 },
      { address: 'Y', amount: 20_000_000, pct: 2 },
    ];
    const trades = [
      tr(0, 'L', 'buy', 1),
      tr(1, 'X', 'buy', 40_000_000), tr(1, 'Y', 'buy', 30_000_000),
      tr(25.1, 'X', 'sell', 10_000_000), tr(25.5, 'Y', 'sell', 10_000_000),
    ];
    const x = computeXray(base(trades, { holders, launchBuyers: 1 }));
    expect(x.marks.map((m) => m.label)).toEqual(['TOP1·2 -2.0%']);
    expect(x.tiles.topSold5mPct).toBeCloseTo(2);
  });

  it('tags feed rows and measures the share of the bag sold', () => {
    const trades = [tr(0, 'DEV', 'buy', 10_000_000), tr(1, 'A', 'buy', 8_000_000), tr(29, 'A', 'sell', 2_000_000)];
    const x = computeXray(base(trades));
    expect(x.feed[0].tags).toEqual(['LB#1']);
    expect(x.feed[0].bagSoldPct).toBeCloseTo(25);
    expect(x.feed[2].tags).toEqual(['DEV', 'NEW']);
  });

  it('bag sold is unknown when the wallet got coins some other way', () => {
    const x = computeXray(base([tr(29, 'Q', 'sell', 5_000_000)]));
    expect(x.feed[0].bagSoldPct).toBeNull();
  });

  it('repeat volume, new buyers, stats', () => {
    const trades: Trade[] = [];
    for (let i = 0; i < 10; i++) trades.push(tr(20 + i * 0.5, 'BOT', i % 2 ? 'sell' : 'buy', 1_000_000));
    trades.push(tr(25, 'N1', 'buy', 1_000_000), tr(26, 'N2', 'buy', 1_000_000), tr(2, 'OLD', 'buy', 1_000_000));
    const x = computeXray(base(trades));
    expect(x.tiles.repeatVol1hPct).toBeCloseTo((10 / 13) * 100);
    expect(x.tiles.newBuyers15m).toBe(3); // BOT, N1, N2
    expect(x.tiles.holdersDelta15m).toBe(80);
    expect(x.feed.find((r) => r.wallet === 'BOT')!.tags).toContain('RPT');
    expect(x.feed.find((r) => r.wallet === 'N2')!.tags).not.toContain('RPT');
    expect(x.stats.mcap).toBeCloseTo(0.0001 * S);
    expect(x.stats.buys5m + x.stats.sells5m).toBe(trades.filter((t) => t.t > T0 + 25 * MIN).length);
  });

  it('rebuilds who held the supply at each minute, and who sold in a mark', () => {
    const trades = [
      tr(0, 'DEV', 'buy', 50_000_000),
      tr(0.1, 'A', 'buy', 100_000_000),
      tr(10, 'A', 'sell', 40_000_000),
      tr(20, 'C', 'buy', 30_000_000),
    ];
    const x = computeXray(base(trades, { launchBuyers: 1 }));
    const at = (k: number) => x.minutes[k].supply!;
    expect(at(30).pool).toBeCloseTo(40);
    expect(at(30).launch).toBeCloseTo(6);
    expect(at(30).dev).toBeCloseTo(5);
    expect(at(30).rest).toBeCloseTo(49);
    expect(at(15).pool).toBeCloseTo(43);
    expect(at(15).launch).toBeCloseTo(6);
    expect(at(5).pool).toBeCloseTo(39);
    expect(at(5).launch).toBeCloseTo(10);
    for (const m of x.minutes) expect(Object.values(m.supply!).reduce((s, v) => s + v, 0)).toBeCloseTo(100);
    const mk = x.marks.find((m) => m.t === T0 + 10 * MIN)!;
    expect(mk.sells).toEqual([{ wallet: 'A', tag: 'LB#1', group: 'launch', pct: 4 }]);
  });

  it('rebuilds each tracked wallet at each minute, for the supply map under the chart pointer', () => {
    const trades = [tr(0, 'A', 'buy', 100_000_000), tr(26, 'A', 'sell', 40_000_000), tr(28, 'Z', 'buy', 10_000_000)];
    const top = [{ rank: 1, address: 'A', pct: 6, tag: null }, { rank: 2, address: 'Q', pct: 2, tag: null }];
    const x = computeXray(base(trades, { chain: { top, top10: { out5m: 0 }, moves: [], launch: { state: 'reading' } } as unknown as ChainSignals }));
    expect(x.walletOrder).toEqual(['A', 'Q']);
    const last = x.minutes[x.minutes.length - 1].wallets!;
    expect(last[0]).toBeCloseTo(6); // today's share, as read from the chain
    expect(x.minutes[25].wallets![0]).toBeCloseTo(10); // before the sale at minute 26
    expect(x.minutes[26].wallets![0]).toBeCloseTo(6);
    expect(x.minutes[0].wallets![1]).toBeCloseTo(2); // no trades: unchanged
  });

  it('leaves the supply unknown before the first trade we saw when history is partial', () => {
    const trades = [tr(10, 'A', 'buy', 1_000_000)];
    const candles = [{ t: T0, close: 0.0001 }];
    const x = computeXray(base(trades, { historyComplete: false, candles }));
    expect(x.minutes[0].supply).toBeNull();
    expect(x.minutes[9].supply).toBeNull();
    expect(x.minutes[10].supply).not.toBeNull();
  });

  it('chart buckets cover first trade to now with carried closes', () => {
    const trades = [tr(0, 'A', 'buy', 1_000_000, 0.0001), tr(10, 'B', 'buy', 1_000_000, 0.0002)];
    const x = computeXray(base(trades));
    expect(x.minutes).toHaveLength(31);
    expect(x.minutes[5].mcap).toBeCloseTo(0.0001 * S);
    expect(x.minutes[30].mcap).toBeCloseTo(0.0002 * S);
    expect(x.stats.ath).toBeCloseTo(0.0002 * S);
    expect(x.stats.mcapChange5mPct).toBeCloseTo(0);
  });

  it('fills the chart from candles before the first trade we saw', () => {
    const candles = [0, 1, 2, 3].map((m) => ({ t: T0 + m * MIN, close: 0.0001 * (m + 1) }));
    const x = computeXray(base([tr(29, 'A', 'buy', 1_000_000, 0.0002)], { candles }));
    expect(x.minutes).toHaveLength(31);
    expect(x.minutes[3].mcap).toBeCloseTo(0.0004 * S);
    expect(x.minutes[10].mcap).toBeCloseTo(0.0004 * S); // carried
    expect(x.minutes[29].mcap).toBeCloseTo(0.0002 * S);
    expect(x.stats.ath).toBeCloseTo(0.0004 * S);
    const y = computeXray(base([], { candles }));
    expect(y.stats.mcap).toBeCloseTo(0.0004 * S);
  });

  it('gives each minute open/high/low: from trades where we saw them, from candles otherwise', () => {
    const candles = [{ t: T0, open: 0.0001, high: 0.0003, low: 0.00005, close: 0.0002 }];
    const trades = [tr(10.1, 'A', 'buy', 1_000_000, 0.0003), tr(10.5, 'B', 'sell', 1_000_000, 0.0001), tr(10.9, 'C', 'buy', 1_000_000, 0.00025)];
    const x = computeXray(base(trades, { candles }));
    const c = x.minutes[0];
    expect([c.open, c.high, c.low, c.mcap].map((v) => v / S)).toEqual([0.0001, 0.0003, 0.00005, 0.0002].map((v) => expect.closeTo(v, 10)));
    const m = x.minutes[10];
    expect(m.open).toBeCloseTo(x.minutes[9].mcap); // opens at the previous close
    expect(m.high).toBeCloseTo(0.0003 * S);
    expect(m.low).toBeCloseTo(0.0001 * S);
    expect(m.mcap).toBeCloseTo(0.00025 * S);
  });

  it('without launch history: no launch buyers, no NEW, pool and info figures win', () => {
    const trades = [tr(20, 'A', 'buy', 8_000_000), tr(29, 'A', 'sell', 2_000_000), tr(29.5, 'DEV', 'sell', 1_000_000)];
    const x = computeXray(base(trades, { historyComplete: false, devHoldPct: 3.2, poolStats: { vol1h: 5000, buys5m: 40, sells5m: 30 } }));
    expect(x.launchBuyerWallets).toEqual([]);
    expect(x.tiles.launchHoldPct).toBeNull();
    expect(x.tiles.newBuyers15m).toBeNull();
    expect(x.tiles.devHoldPct).toBeCloseTo(3.2);
    expect(x.feed.flatMap((r) => r.tags)).not.toContain('NEW');
    expect(x.feed.flatMap((r) => r.tags).some((t) => t.startsWith('LB#'))).toBe(false);
    expect(x.stats).toMatchObject({ vol1h: 5000, buys5m: 40, sells5m: 30 });
  });

  it('works with no trades', () => {
    const x = computeXray(base([], { dev: null, poolTokens: null }));
    expect(x.stats.mcap).toBeNull();
    expect(x.minutes).toEqual([]);
    expect(x.notes.length).toBe(2);
  });
});

describe('markLabel', () => {
  it('compresses top ranks', () => {
    expect(markLabel(['TOP5', 'TOP2', 'TOP8'])).toBe('TOP2·5·8');
    expect(markLabel(['DEV'])).toBe('DEV');
    expect(markLabel(['LB#3', 'TOP2'])).toBe('LB#3·TOP2');
  });
});

describe('normalize', () => {
  const coin = 'COIN';
  it('reads a REST buy and sell by which way the coin moved', () => {
    const buy = tradeFromRest({ attributes: { to_token_address: coin, from_token_address: 'SOL', to_token_amount: '1000', from_token_amount: '0.5', price_to_in_usd: '0.1', volume_in_usd: '100', block_timestamp: '2026-12-08T13:00:00Z', tx_from_address: 'W', tx_hash: 'h', pool_address: 'P' } }, coin);
    expect(buy).toMatchObject({ side: 'buy', tokens: 1000, priceUsd: 0.1, wallet: 'W' });
    const sell = tradeFromRest({ attributes: { from_token_address: coin, to_token_address: 'SOL', from_token_amount: '500', price_from_in_usd: '0.09', volume_in_usd: '45', block_timestamp: '2026-12-08T13:00:01Z', tx_from_address: 'W' } }, coin);
    expect(sell).toMatchObject({ side: 'sell', tokens: 500, priceUsd: 0.09 });
  });
  it('reads a stream trade and merges duplicates', () => {
    const s = tradeFromStream({ c: 'G2', pa: 'P', tx: 'h', txf: 'W', ty: 'b', to: 1000, vo: 100, pu: 0.1, t: Date.parse('2026-12-08T13:00:00Z') })!;
    const r = tradeFromRest({ attributes: { to_token_address: coin, from_token_address: 'SOL', to_token_amount: '1000', price_to_in_usd: '0.1', volume_in_usd: '100', block_timestamp: '2026-12-08T13:00:00Z', tx_from_address: 'W', tx_hash: 'h' } }, coin)!;
    expect(mergeTrades([r], [s])).toHaveLength(1);
  });
});

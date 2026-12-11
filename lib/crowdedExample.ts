// A made-up coin for the design lab: three hours of minutes with big moves packed close together,
// to show how the stems chart copes when moves crowd. Not real data; the lab labels it EXAMPLE.

import type { BuyMark, GroupKey, Mark, Minute, Trader } from './types';

const N = 180;
const T0 = Date.UTC(2026, 11, 11, 4, 30);

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

// [minute, side, group, % of supply]
const MOVES: [number, 'buy' | 'sell', GroupKey, number][] = [
  // launch buyers take profit on the first run, several wallets in a few minutes
  [22, 'sell', 'launch', 2.4], [23, 'sell', 'launch', 0.9], [24, 'sell', 'top', 1.6], [26, 'sell', 'dev', 0.8],
  [27, 'buy', 'rest', 1.1],
  // a fight at the top: buys and sales in the same minutes
  [40, 'buy', 'top', 1.4], [41, 'sell', 'launch', 1.8], [41, 'sell', 'rest', 0.6], [42, 'buy', 'rest', 0.9],
  [43, 'sell', 'top', 2.2], [44, 'sell', 'dev', 3.1], [45, 'buy', 'launch', 0.7],
  // the owner's case: launch buyers twice, ten minutes apart, the second next to top 10
  [70, 'sell', 'launch', 1.2], [80, 'sell', 'top', 2.0], [81, 'sell', 'launch', 0.74],
  // a slow bleed: one group after another
  [100, 'sell', 'rest', 0.8], [103, 'sell', 'top', 1.1], [106, 'sell', 'launch', 0.6], [109, 'sell', 'dev', 1.4],
  [112, 'sell', 'rest', 0.55],
  // dip buyers
  [128, 'buy', 'rest', 2.6], [129, 'buy', 'top', 0.8], [131, 'buy', 'rest', 0.7],
  // the last minutes: a dump into the present
  [172, 'sell', 'top', 4.2], [174, 'sell', 'launch', 1.3], [176, 'sell', 'dev', 0.9], [178, 'sell', 'rest', 0.6],
  [179, 'sell', 'top', 1.0],
];

export function crowdedExample() {
  const r = rng(11);
  const minutes: Minute[] = [];
  let v = 62_000;
  const drift = (i: number) =>
    i < 20 ? 0.03 : i < 22 ? 0.05 : i < 30 ? -0.025 : i < 40 ? 0.02 : i < 46 ? -0.02 : i < 100 ? 0.002 : i < 115 ? -0.012 : i < 128 ? -0.004 : i < 135 ? 0.02 : i < 172 ? 0.003 : -0.03;
  for (let i = 0; i < N; i++) {
    const open = v;
    v = Math.max(8_000, v * (1 + drift(i) + (r() - 0.5) * 0.03));
    const hi = Math.max(open, v) * (1 + r() * 0.01), lo = Math.min(open, v) * (1 - r() * 0.01);
    minutes.push({ t: T0 + i * 60_000, mcap: v, open, high: hi, low: lo, buyUsd: 400 + r() * 2500, sellUsd: 400 + r() * 2500, supply: null });
  }
  const wallet = (k: number) => `Ex${(k * 7919).toString(36).padStart(6, 'x')}mp1e${k}`;
  const marks: Mark[] = [];
  const buyMarks: BuyMark[] = [];
  MOVES.forEach(([i, side, g, pct], k) => {
    const tr: Trader = { wallet: wallet(k), tag: null, group: g, pct };
    const t = minutes[i].t;
    if (side === 'sell') {
      const m = marks.find((x) => x.minute === i);
      if (m) { m.sells.push(tr); m.pct += pct; } else marks.push({ t, minute: i, label: '', pct, sells: [tr] });
    } else {
      const m = buyMarks.find((x) => x.minute === i);
      if (m) { m.buys.push(tr); m.pct += pct; } else buyMarks.push({ t, minute: i, pct, buys: [tr] });
    }
  });
  const ath = Math.max(...minutes.map((m) => m.high));
  return { minutes, marks, buyMarks, ath };
}

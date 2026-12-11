// A made-up coin for the design lab: three hours of minutes with big moves packed close together,
// to show how the stems chart copes when moves crowd. Not real data; the lab labels it EXAMPLE.

import type { BuyMark, GroupKey, Mark, Minute, Trader } from './types';

const N = 180;
const T0 = Date.UTC(2026, 11, 11, 4, 30);

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

// [minute, side, group, % of supply]. Real dumps land within seconds to a few minutes, so most
// bunches here share one or two minutes.
const MOVES: [number, 'buy' | 'sell', GroupKey, number][] = [
  // launch buyers take profit on the first run, then top 10 and the dev in the next minute
  [22, 'sell', 'launch', 2.4], [22, 'sell', 'launch', 0.9], [23, 'sell', 'top', 1.6], [23, 'sell', 'dev', 0.8],
  [25, 'buy', 'rest', 1.1],
  // a fight at the top: buys and sales in the same minutes
  [41, 'buy', 'top', 1.4], [41, 'sell', 'launch', 1.8], [41, 'sell', 'rest', 0.6], [42, 'buy', 'rest', 0.9],
  [42, 'sell', 'top', 2.2], [42, 'sell', 'dev', 3.1], [43, 'buy', 'launch', 0.7],
  // top 10 and launch buyers in the same minute, launch buyers again a minute later
  [80, 'sell', 'top', 2.0], [80, 'sell', 'launch', 1.2], [81, 'sell', 'launch', 0.74],
  // a slow bleed: one group after another
  [100, 'sell', 'rest', 0.8], [103, 'sell', 'top', 1.1], [106, 'sell', 'launch', 0.6], [109, 'sell', 'dev', 1.4],
  // dip buyers
  [128, 'buy', 'rest', 2.6], [128, 'buy', 'top', 0.8], [129, 'buy', 'rest', 0.7],
  // the last minutes: a dump into the present, four groups in three minutes
  [176, 'sell', 'top', 4.2], [176, 'sell', 'launch', 1.3], [177, 'sell', 'dev', 0.9], [177, 'sell', 'rest', 0.6],
  [178, 'sell', 'top', 1.0],
];

export function crowdedExample() {
  const r = rng(11);
  const minutes: Minute[] = [];
  let v = 62_000;
  const drift = (i: number) =>
    i < 20 ? 0.03 : i < 22 ? 0.05 : i < 30 ? -0.025 : i < 41 ? 0.02 : i < 46 ? -0.02 : i < 100 ? 0.002 : i < 115 ? -0.012 : i < 128 ? -0.004 : i < 135 ? 0.02 : i < 176 ? 0.003 : -0.05;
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

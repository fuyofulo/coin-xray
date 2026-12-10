// The example coin at /c/demo: made-up trades and balances, run through the same calculations as a real coin,
// so the page can be designed and shown without spending CoinGecko calls. Every number here is invented.
// Deterministic: the same story every time, ending at `now`.
import { holderSignals } from './holders';
import { computeXray } from './signals';
import type { CoinMeta } from './source';
import type { Holder, Launch, Snap, Trade, Xray } from './types';

export const DEMO_COIN = 'demo';

const MIN = 60_000;
const S = 1_000_000_000;
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function demoXray(now: number): { meta: CoinMeta; xray: Xray } {
  const r = rng(20261211);
  const addr = (len = 44) => Array.from({ length: len }, () => B58[Math.floor(r() * 58)]).join('');
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];

  const POOL = addr(), DEV = addr();
  const bundle = Array.from({ length: 8 }, () => addr());
  const whales = Array.from({ length: 4 }, () => addr());
  const bots = Array.from({ length: 3 }, () => addr());
  const crowd = Array.from({ length: 1600 }, () => addr());

  // One constant-product pool from launch on (the curve and the pool, joined): price = usd / tokens.
  let X = 800_000_000, Y = 5_000;
  const k = X * Y;
  const bal: Record<string, number> = {};
  const trades: Trade[] = [];
  const snaps: Snap[] = [];
  let txn = 0;
  const t0 = now - 200 * MIN;
  const watchFrom = now - 60 * MIN; // "our chain reads started an hour ago"

  const buy = (t: number, w: string, usd: number) => {
    const out = X - k / (Y + usd);
    Y += usd; X -= out;
    bal[w] = (bal[w] ?? 0) + out;
    trades.push({ t, wallet: w, side: 'buy', tokens: out, usd, priceUsd: Y / X, tx: addr(88), pool: POOL });
    txn++;
  };
  const sell = (t: number, w: string, tokens: number) => {
    tokens = Math.min(tokens, bal[w] ?? 0);
    if (tokens <= 0) return;
    const usd = Y - k / (X + tokens);
    X += tokens; Y -= usd;
    bal[w] -= tokens;
    trades.push({ t, wallet: w, side: 'sell', tokens, usd, priceUsd: Y / X, tx: addr(88), pool: POOL });
    txn++;
  };
  const buyPct = (t: number, w: string, pct: number) => {
    // usd that buys `pct` of supply at the current pool
    const want = (pct / 100) * S;
    buy(t, w, k / (X - want) - Y);
  };

  // Launch: the dev and an eight-wallet bundle take ~22% in the first seconds.
  buyPct(t0, DEV, 3.2);
  const launchPct: number[] = [];
  bundle.forEach((w, i) => {
    const p = 1.4 + r() * 1.6;
    launchPct.push(p);
    buyPct(t0 + 400 + i * 150, w, p);
  });

  // Scripted moments (minutes after launch) that the signals should pick up.
  const script: Record<number, (t: number) => void> = {
    18: (t) => whales.forEach((w, i) => buyPct(t + i * 9_000, w, 2.2 + i * 0.6)),
    74: (t) => { sell(t, bundle[0], (bal[bundle[0]] ?? 0) * 0.85); sell(t + 20_000, bundle[3], (bal[bundle[3]] ?? 0)); },
    92: (t) => sell(t, DEV, (1.1 / 100) * S),
    118: (t) => { sell(t, whales[1], (bal[whales[1]] ?? 0) * 0.6); sell(t + 15_000, whales[2], (bal[whales[2]] ?? 0) * 0.4); },
    150: (t) => buyPct(t, whales[0], 1.2),
    176: (t) => sell(t, bundle[5], (bal[bundle[5]] ?? 0) * 0.7),
    192: (t) => { sell(t, whales[3], (bal[whales[3]] ?? 0) * 0.5); sell(t + 8_000, bundle[2], (bal[bundle[2]] ?? 0) * 0.5); },
  };
  // A transfer, not a sale: one bundle wallet sends most of its bag to a fresh wallet.
  const fresh = addr();
  const sendAt = now - 9 * MIN;

  // market cap the crowd steers toward, by minute since launch
  const knots: [number, number][] = [[0, 9e3], [12, 7e4], [50, 1.85e5], [70, 1.6e5], [125, 7.5e4], [160, 8e4], [200, 1.05e5]];
  const path = (m: number) => {
    for (let i = 1; i < knots.length; i++) {
      const [m0, v0] = knots[i - 1], [m1, v1] = knots[i];
      if (m <= m1) return v0 * (v1 / v0) ** ((m - m0) / (m1 - m0));
    }
    return knots[knots.length - 1][1];
  };
  let nextSnap = watchFrom;
  for (let t = t0 + 60_000; t <= now; ) {
    const m = Math.floor((t - t0) / MIN);
    if (script[m]) { script[m](t); delete script[m]; }
    if (t >= sendAt && bal[bundle[6]] > 0 && !bal[fresh]) { bal[fresh] = bal[bundle[6]] * 0.9; bal[bundle[6]] *= 0.1; }
    while (nextSnap <= t) { snaps.push({ t: nextSnap, bal: { ...bal, [POOL]: X } }); nextSnap += MIN; }

    // the crowd leans toward a story: run up, a long fade, a base, then a slow climb
    const mcap = (Y / X) * S;
    const target = path(m);
    const pBuy = 0.5 + Math.max(-0.3, Math.min(0.3, Math.log(target / mcap) * 2));
    const busy = m < 60 ? 4_000 : m < 125 ? 6_000 : 8_000;
    if (r() < 0.07) {
      // repeat traders: same three wallets in and out
      const w = pick(bots);
      if ((bal[w] ?? 0) > 0 && r() < 0.5) sell(t, w, bal[w]); else buy(t, w, (mcap / 1500) * (1 + r() * 2));
    } else if (r() < pBuy) {
      // small wallets stay small: one that already holds 0.15% of supply sits this one out
      let w = pick(crowd);
      for (let i = 0; i < 6 && (bal[w] ?? 0) > 0.0015 * S; i++) w = pick(crowd);
      buy(t, w, Math.exp(Math.log(mcap / 1500) + (r() - 0.5) * 2));
    } else {
      const holdersNow = crowd.filter((w) => (bal[w] ?? 0) > 0);
      if (holdersNow.length) { const w = pick(holdersNow); sell(t, w, bal[w] * (r() < 0.6 ? 1 : 0.3 + r() * 0.5)); }
    }
    t += busy * (0.3 + r() * 1.4);
  }
  snaps.push({ t: now, bal: { ...bal, [POOL]: X } });

  const launch: Launch = {
    t0, creator: DEV, creatorAccounts: [addr()], creatorBoughtPct: 3.2, curve: null, windowS: 5,
    wallets: bundle.map((owner, i) => ({ owner, accounts: [addr()], boughtPct: launchPct[i] })), txs: 31,
  };
  const chain = holderSignals({ now, supply: S, snaps, exclude: [POOL], poolTokens: X, dev: DEV, launch: { state: 'ready', launch }, trades });
  const last = snaps[snaps.length - 1].bal;
  const holders: Holder[] = Object.entries(last)
    .filter(([o, b]) => o !== POOL && b > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 40)
    .map(([address, amount]) => ({ address, amount, pct: (amount / S) * 100 }));
  const countAt = (b: Record<string, number>) => Object.entries(b).filter(([o, v]) => o !== POOL && v > 0).length;
  const ago15 = [...snaps].reverse().find((s) => s.t <= now - 15 * MIN);

  const xray = computeXray({
    now, supply: S, dev: DEV, poolTokens: X, poolAddresses: [POOL], holders,
    holderCount: countAt(last), holderCountAgo15m: ago15 ? countAt(ago15.bal) : null,
    trades, historyComplete: true, devHoldPct: chain?.dev?.pct ?? null,
    launchWallets: bundle, balances: last, chain,
    athPriceUsd: Math.max(...trades.map((t) => t.priceUsd)),
  });
  xray.notes.unshift('Example coin: every trade, wallet and number on this page is made up, to show how the X-ray reads.');

  const meta: CoinMeta = {
    address: DEMO_COIN, name: 'Example coin', symbol: 'EXAMPLE', image: null, dev: DEV, pool: POOL, dex: 'pumpswap',
    poolCreatedAt: new Date(t0 + 12 * MIN).toISOString(), graduatedAt: new Date(t0 + 12 * MIN).toISOString(),
    liquidityUsd: Y * 2, poolTokensEstimated: false, plan: 'pro', gated: [], historyFrom: t0, example: true,
  };
  return { meta, xray };
}

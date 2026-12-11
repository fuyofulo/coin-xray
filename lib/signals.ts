// Every number on the X-ray terminal, from trades + holders. Pure: no I/O, no clock.
import type {
  BuyMark, FeedRow, Flow, Group, GroupKey, HolderRow, Mark, Minute, Stats, Tiles, Trade, Xray, XrayInput,
} from './types';

const MIN = 60_000;
const GROUPS: GroupKey[] = ['pool', 'launch', 'top', 'dev', 'rest'];

export const DEFAULTS = {
  launchBuyers: 50,
  repeatTrades: 10,
  feedSize: 40,
  chartMinutes: 180,
  markMinPct: 0.5, // one wallet selling at least this share of supply within a minute gets a chart marker
  topN: 10,
};

export function computeXray(inp: XrayInput): Xray {
  const now = inp.now;
  const S = inp.supply > 0 ? inp.supply : 1;
  const pp = (tokens: number) => (tokens / S) * 100;
  const full = inp.historyComplete ?? true;
  const fromChain = inp.launchWallets != null;
  const LBN = fromChain ? 0 : full ? inp.launchBuyers ?? DEFAULTS.launchBuyers : 0; // first buyers by trade need trades since launch
  const RPT = inp.repeatTrades ?? DEFAULTS.repeatTrades;
  const FEED = inp.feedSize ?? DEFAULTS.feedSize;
  const notes: string[] = [];

  const trades = inp.trades.filter((t) => t.t <= now).sort((a, b) => a.t - b.t);

  // ---- who is who -------------------------------------------------------
  const pool = new Set(inp.poolAddresses);
  if (inp.poolTokens && inp.poolTokens > 0) {
    // CoinGecko lists the pool's token account owner among the holders; its amount matches the pool balance.
    for (const h of inp.holders) if (Math.abs(h.amount - inp.poolTokens) / inp.poolTokens < 0.005) pool.add(h.address);
  }
  const holders = inp.holders.filter((h) => !pool.has(h.address)).sort((a, b) => b.amount - a.amount);
  const realBal = new Map<string, number>([...Object.entries(inp.balances ?? {}), ...holders.map((h) => [h.address, h.amount] as [string, number])]);
  const topRank = new Map(holders.map((h, i) => [h.address, i + 1]));
  const top10 = new Set(holders.slice(0, DEFAULTS.topN).map((h) => h.address));
  const dev = inp.dev;

  const launchIdx = new Map<string, number>();
  for (const w of inp.launchWallets ?? []) if (w !== dev && !pool.has(w) && !launchIdx.has(w)) launchIdx.set(w, launchIdx.size + 1);
  for (const t of trades) {
    if (launchIdx.size >= LBN) break;
    if (t.side === 'buy' && t.wallet !== dev && !pool.has(t.wallet) && !launchIdx.has(t.wallet)) {
      launchIdx.set(t.wallet, launchIdx.size + 1);
    }
  }

  const groupOf = (w: string): GroupKey =>
    pool.has(w) ? 'pool' : w === dev ? 'dev' : launchIdx.has(w) ? 'launch' : top10.has(w) ? 'top' : 'rest';

  const tagsOf = (w: string): string[] => {
    const tags: string[] = [];
    if (w === dev) tags.push('DEV');
    if (launchIdx.has(w)) tags.push(`LB#${launchIdx.get(w)}`);
    const r = topRank.get(w);
    if (r && r <= DEFAULTS.topN) tags.push(`TOP${r}`);
    return tags;
  };

  // ---- one pass over trades: balances before each trade, first trades ---
  const tradeBal = new Map<string, number>();
  const firstTrade = new Map<string, Trade>();
  const walletTimes = new Map<string, number[]>();
  const balBefore: number[] = new Array(trades.length);
  trades.forEach((t, i) => {
    const b = tradeBal.get(t.wallet) ?? 0;
    balBefore[i] = b;
    tradeBal.set(t.wallet, b + (t.side === 'buy' ? t.tokens : -t.tokens));
    if (!firstTrade.has(t.wallet)) firstTrade.set(t.wallet, t);
    let arr = walletTimes.get(t.wallet);
    if (!arr) walletTimes.set(t.wallet, (arr = []));
    arr.push(t.t);
  });
  const balNow = (w: string) => realBal.get(w) ?? Math.max(0, tradeBal.get(w) ?? 0);

  // ---- supply groups ----------------------------------------------------
  const nowPct: Record<GroupKey, number> = { pool: 0, launch: 0, top: 0, dev: 0, rest: 0 };
  if (inp.poolTokens != null) nowPct.pool = pp(inp.poolTokens);
  else notes.push('Pool balance unknown: the pool share is counted in "everyone else".');
  if (dev) nowPct.dev = inp.devHoldPct ?? pp(balNow(dev));
  else notes.push('Dev wallet unknown.');
  for (const w of launchIdx.keys()) nowPct.launch += pp(balNow(w));
  for (const w of top10) if (groupOf(w) === 'top') nowPct.top += pp(balNow(w));
  nowPct.rest = Math.max(0, 100 - nowPct.pool - nowPct.dev - nowPct.launch - nowPct.top);

  const windowDelta = (ms: number): Record<GroupKey, number> => {
    const d: Record<GroupKey, number> = { pool: 0, launch: 0, top: 0, dev: 0, rest: 0 };
    for (let i = trades.length - 1; i >= 0 && trades[i].t > now - ms; i--) {
      const t = trades[i];
      const net = pp(t.side === 'buy' ? t.tokens : -t.tokens);
      d[groupOf(t.wallet)] += net;
      d.pool -= net; // every trade swaps against the pool
    }
    return d;
  };
  const d5 = windowDelta(5 * MIN);
  const d15 = windowDelta(15 * MIN);
  const groups: Group[] = GROUPS.map((key) => ({ key, pct: nowPct[key], d5m: d5[key], d15m: d15[key] }));

  // Where the 15-minute changes went. Trades go through the pool, so this is a
  // pro-rata estimate: each losing group's loss is split over the gaining groups.
  const flows15m: Flow[] = [];
  const outs = GROUPS.filter((g) => d15[g] < 0);
  const ins = GROUPS.filter((g) => d15[g] > 0);
  const totalIn = ins.reduce((s, g) => s + d15[g], 0);
  if (totalIn > 0) {
    for (const a of outs) for (const b of ins) {
      const pct = (-d15[a] * d15[b]) / totalIn;
      if (pct >= 0.05) flows15m.push({ from: a, to: b, pct });
    }
    flows15m.sort((x, y) => y.pct - x.pct);
  }

  // ---- stats ------------------------------------------------------------
  const last = trades[trades.length - 1];
  const priceAt = (ms: number): number | null => {
    let p: number | null = null;
    for (const t of trades) { if (t.t > ms) break; if (t.priceUsd > 0) p = t.priceUsd; }
    return p;
  };
  const candleBefore = (ms: number) => {
    let p: number | null = null;
    for (const c of inp.candles ?? []) if (c.t <= ms && c.close > 0) p = c.close;
    return p;
  };
  const lastPrice = last ? priceAt(now) : candleBefore(now);
  const p5 = priceAt(now - 5 * MIN) ?? candleBefore(now - 5 * MIN);
  let athPrice = 0;
  for (const t of trades) if (t.priceUsd > athPrice) athPrice = t.priceUsd;
  for (const c of inp.candles ?? []) if (c.t <= now && c.close > athPrice) athPrice = c.close;
  if (inp.athPriceUsd && inp.athPriceUsd > athPrice) athPrice = inp.athPriceUsd;
  const inWindow = (ms: number) => trades.filter((t) => t.t > now - ms);
  const h1 = inWindow(60 * MIN);
  const m5 = inWindow(5 * MIN);
  const holdersDelta15m =
    inp.holderCount != null && inp.holderCountAgo15m != null ? inp.holderCount - inp.holderCountAgo15m : null;
  const stats: Stats = {
    mcap: lastPrice != null ? lastPrice * S : null,
    mcapChange5mPct: lastPrice != null && p5 ? (lastPrice / p5 - 1) * 100 : null,
    ath: athPrice > 0 ? athPrice * S : null,
    vol1h: inp.poolStats?.vol1h ?? h1.reduce((s, t) => s + t.usd, 0),
    buys5m: inp.poolStats?.buys5m ?? m5.filter((t) => t.side === 'buy').length,
    sells5m: inp.poolStats?.sells5m ?? m5.filter((t) => t.side === 'sell').length,
    holders: inp.holderCount,
    holdersDelta15m,
    lastTradeAgoMs: last ? now - last.t : null,
    firstTrade: trades[0]?.t ?? null,
  };

  // ---- chart: one-minute buckets, close market cap + buy/sell volume ----
  const minutes: Minute[] = [];
  const candles = (inp.candles ?? []).filter((c) => c.t <= now && c.close > 0).sort((a, b) => a.t - b.t);
  const candleAt = new Map(candles.map((c) => [Math.floor(c.t / MIN) * MIN, c]));
  const firstT = Math.min(trades[0]?.t ?? Infinity, candles[0]?.t ?? Infinity);
  if (Number.isFinite(firstT)) {
    const nowMin = Math.floor(now / MIN) * MIN;
    const start = Math.max(Math.floor(firstT / MIN) * MIN, nowMin - (DEFAULTS.chartMinutes - 1) * MIN);
    let close = priceAt(start - 1) ?? [...candles].reverse().find((c) => c.t < start)?.close ?? trades[0]?.priceUsd ?? candles[0].close;
    let i = trades.findIndex((t) => t.t >= start);
    if (i < 0) i = trades.length;
    for (let m = start; m <= nowMin; m += MIN) {
      let buyUsd = 0, sellUsd = 0, traded = false;
      let open = close, high = close, low = close;
      for (; i < trades.length && trades[i].t < m + MIN; i++) {
        const t = trades[i];
        if (t.side === 'buy') buyUsd += t.usd; else sellUsd += t.usd;
        if (t.priceUsd > 0) {
          close = t.priceUsd; traded = true;
          if (close > high) high = close;
          if (close < low) low = close;
        }
      }
      const c = candleAt.get(m);
      if (!traded && c) {
        // a minute we saw no trades in: CoinGecko's candle, open/high/low where it gives them
        close = c.close;
        open = c.open && c.open > 0 ? c.open : open;
        high = Math.max(c.high && c.high > 0 ? c.high : close, open, close);
        low = Math.min(c.low && c.low > 0 ? c.low : close, open, close);
      }
      minutes.push({ t: m, mcap: close * S, open: open * S, high: high * S, low: low * S, buyUsd, sellUsd, supply: null });
    }
  }

  // ---- chart: who held the supply at each minute's close ----------------
  const walletOrder = (inp.chain?.top ?? []).map((h) => h.address);
  // Start from today's shares and undo the trades after each minute, newest first.
  if (minutes.length) {
    const share = { ...nowPct };
    const wIdx = new Map(walletOrder.map((a, i) => [a, i]));
    const wShare = (inp.chain?.top ?? []).map((h) => h.pct);
    const seenFrom = full ? -Infinity : trades[0]?.t ?? Infinity;
    let j = trades.length - 1;
    for (let k = minutes.length - 1; k >= 0; k--) {
      const end = minutes[k].t + MIN;
      for (; j >= 0 && trades[j].t >= end; j--) {
        const t = trades[j];
        const net = pp(t.side === 'buy' ? t.tokens : -t.tokens);
        share[groupOf(t.wallet)] -= net;
        share.pool += net;
        const wi = wIdx.get(t.wallet);
        if (wi != null) wShare[wi] -= net;
      }
      if (end <= seenFrom) break;
      minutes[k].supply = Object.fromEntries(GROUPS.map((g) => [g, Math.max(0, share[g])])) as Record<GroupKey, number>;
      if (wShare.length) minutes[k].wallets = wShare.map((v) => Math.round(Math.max(0, v) * 1000) / 1000);
    }
  }

  // ---- chart markers: big sells by one wallet within a minute ----------
  const marks: Mark[] = [];
  const buyMarks: BuyMark[] = [];
  if (minutes.length) {
    const start = minutes[0].t;
    const perWalletMinute = new Map<string, { m: number; w: string; side: 'buy' | 'sell'; tokens: number }>();
    for (const t of trades) {
      if (t.t < start) continue;
      const m = Math.floor(t.t / MIN) * MIN;
      const k = `${m}|${t.wallet}|${t.side}`;
      const e = perWalletMinute.get(k) ?? { m, w: t.wallet, side: t.side, tokens: 0 };
      e.tokens += t.tokens;
      perWalletMinute.set(k, e);
    }
    const byMinute = new Map<number, { w: string; pct: number }[]>();
    const buysByMinute = new Map<number, { w: string; pct: number }[]>();
    for (const e of perWalletMinute.values()) {
      const pct = pp(e.tokens);
      if (pct < DEFAULTS.markMinPct) continue;
      const into = e.side === 'sell' ? byMinute : buysByMinute;
      const arr = into.get(e.m) ?? [];
      arr.push({ w: e.w, pct });
      into.set(e.m, arr);
    }
    for (const [m, arr] of [...buysByMinute.entries()].sort((a, b) => a[0] - b[0])) {
      arr.sort((a, b) => b.pct - a.pct);
      const buys = arr.map((x) => ({ wallet: x.w, tag: tagsOf(x.w)[0] ?? null, group: groupOf(x.w), pct: x.pct }));
      buyMarks.push({ t: m, minute: (m - start) / MIN, pct: arr.reduce((s, x) => s + x.pct, 0), buys });
    }
    for (const [m, arr] of [...byMinute.entries()].sort((a, b) => a[0] - b[0])) {
      const pct = arr.reduce((s, x) => s + x.pct, 0);
      arr.sort((a, b) => b.pct - a.pct);
      const sells = arr.map((x) => ({ wallet: x.w, tag: tagsOf(x.w)[0] ?? null, group: groupOf(x.w), pct: x.pct }));
      marks.push({ t: m, minute: (m - start) / MIN, label: `${markLabel(arr.map((x) => tagsOf(x.w)[0] ?? 'BIG'))} -${pct.toFixed(1)}%`, pct, sells });
    }
  }

  // ---- tiles ------------------------------------------------------------
  let topSold = 0;
  for (const t of m5) if (t.side === 'sell' && top10.has(t.wallet)) topSold += t.tokens;
  const h1Count = new Map<string, number>();
  for (const t of h1) h1Count.set(t.wallet, (h1Count.get(t.wallet) ?? 0) + 1);
  const h1Usd = h1.reduce((s, t) => s + t.usd, 0);
  const repeatUsd = h1.reduce((s, t) => s + ((h1Count.get(t.wallet) ?? 0) >= RPT ? t.usd : 0), 0);
  let newBuyers = 0;
  for (const f of firstTrade.values()) if (f.side === 'buy' && f.t > now - 15 * MIN) newBuyers++;
  const tiles: Tiles = {
    topSold5mPct: inp.chain?.top10.out5m ?? pp(topSold),
    launchHoldPct: full || fromChain ? nowPct.launch : null,
    devHoldPct: dev ? nowPct.dev : null,
    repeatVol1hPct: h1Usd > 0 ? (repeatUsd / h1Usd) * 100 : null,
    newBuyers15m: full ? newBuyers : null,
    holdersDelta15m,
  };

  // ---- trades feed ------------------------------------------------------
  const feed: FeedRow[] = [];
  const minUsd = inp.feedMinUsd ?? 0;
  for (let i = trades.length - 1; i >= 0 && feed.length < FEED; i--) {
    const t = trades[i];
    if (t.usd < minUsd) continue;
    const tags = tagsOf(t.wallet);
    const times = walletTimes.get(t.wallet) ?? [];
    const inHour = countBetween(times, t.t - 60 * MIN, t.t);
    if (inHour >= RPT) tags.push('RPT');
    if (full && firstTrade.get(t.wallet) === t) tags.push('NEW');
    const before = balBefore[i];
    const bagSoldPct = t.side === 'sell' && before > 0 && before >= t.tokens * 0.999 ? Math.min(100, (t.tokens / before) * 100) : null;
    feed.push({ t: t.t, side: t.side, usd: t.usd, mcap: t.priceUsd * S, tags, wallet: t.wallet, bagSoldPct, tx: t.tx });
  }

  // ---- top holders ------------------------------------------------------
  const net15 = new Map<string, number>();
  for (const t of inWindow(15 * MIN)) net15.set(t.wallet, (net15.get(t.wallet) ?? 0) + (t.side === 'buy' ? t.tokens : -t.tokens));
  const topHolders: HolderRow[] = holders.slice(0, DEFAULTS.topN).map((h, i) => ({
    rank: i + 1,
    address: h.address,
    tag: h.address === dev ? 'DEV' : launchIdx.has(h.address) ? `LB#${launchIdx.get(h.address)}` : null,
    pct: h.pct || pp(h.amount),
    d15m: pp(net15.get(h.address) ?? 0),
  }));

  return { stats, minutes, marks, buyMarks, groups, flows15m, tiles, feed, topHolders, launchBuyerWallets: [...launchIdx.keys()], chain: inp.chain ?? null, walletOrder, notes };
}

// "TOP2·5·8" when every seller is a top holder, otherwise the tags joined.
export function markLabel(tags: string[]): string {
  if (tags.length > 1 && tags.every((t) => t.startsWith('TOP'))) {
    const ranks = tags.map((t) => parseInt(t.slice(3), 10)).sort((a, b) => a - b);
    return `TOP${ranks.join('·')}`;
  }
  return tags.join('·');
}

// Count of sorted times in [lo, hi].
function countBetween(sorted: number[], lo: number, hi: number): number {
  return upper(sorted, hi) - lower(sorted, lo);
}
function lower(a: number[], x: number): number {
  let l = 0, h = a.length;
  while (l < h) { const m = (l + h) >> 1; if (a[m] < x) l = m + 1; else h = m; }
  return l;
}
function upper(a: number[], x: number): number {
  let l = 0, h = a.length;
  while (l < h) { const m = (l + h) >> 1; if (a[m] <= x) l = m + 1; else h = m; }
  return l;
}

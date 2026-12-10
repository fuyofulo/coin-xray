// Load one coin from CoinGecko and turn it into the X-ray. Server only.
// Trades and holder counts are kept in memory per coin, so each refresh adds to what we already saw.
import { cg, cgConfig, cgOptional } from './coingecko';
import { holdersFromRest, mergeTrades, tradeFromRest } from './normalize';
import { chainView, type ChainView } from './chain';
import { holderSignals } from './holders';
import { computeXray } from './signals';
import type { Holder, Trade, Xray } from './types';

const NET = 'solana';
type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface CoinMeta {
  address: string;
  name: string;
  symbol: string;
  image: string | null;
  dev: string | null;
  pool: string | null;
  dex: string | null;
  poolCreatedAt: string | null;
  graduatedAt: string | null;
  liquidityUsd: number | null;
  poolTokensEstimated: boolean;
  plan: 'demo' | 'pro';
  gated: string[]; // features locked on this key
  historyFrom: number | null; // earliest trade we hold (ms)
  example?: boolean; // the made-up coin at /c/demo
}

interface CoinState {
  trades: Trade[];
  holderCounts: { t: number; count: number }[];
  backfilled: boolean;
  cache: Map<string, { at: number; p: Promise<J> }>;
}

// Seconds between refreshes per endpoint. Free-key pool trades are cached 60 s upstream (s-maxage=60, checked 8 Dec),
// and one response spans ~3 min on a busy coin, so polling every 30 s misses nothing.
const TTL = {
  demo: { info: 120e3, token: 300e3, pool: 60e3, ohlcv: 300e3, ohlcvH: 300e3, trades: 30e3 },
  pro: { info: 60e3, token: 300e3, pool: 30e3, ohlcv: 300e3, ohlcvH: 300e3, trades: 10e3 },
} as const;

// Fetch at most once per ttl; concurrent callers share one request; a failed fetch is retried next time.
function every(s: CoinState, k: string, ttl: number, now: number, fn: () => Promise<J>): Promise<J> {
  const c = s.cache.get(k);
  if (c && now - c.at < ttl) return c.p;
  const p = fn();
  s.cache.set(k, { at: now, p });
  p.catch(() => { if (s.cache.get(k)?.p === p) s.cache.delete(k); });
  return p;
}
const states = new Map<string, CoinState>();
const st = (coin: string) => {
  let s = states.get(coin);
  if (!s) states.set(coin, (s = { trades: [], holderCounts: [], backfilled: false, cache: new Map() }));
  return s;
};

// Endpoints this key can't reach: skip them for an hour instead of asking every refresh.
const locked = new Map<string, number>();
const isLocked = (k: string, now: number) => (locked.get(k) ?? 0) > now;
const lock = (k: string, now: number) => locked.set(k, now + 3600_000);

const n = (v: unknown) => { const x = parseFloat(String(v ?? '')); return Number.isFinite(x) ? x : null; };

export async function loadXray(coin: string, opts: { feedMinUsd?: number } = {}, now = Date.now()): Promise<{ meta: CoinMeta; xray: Xray }> {
  const s = st(coin);
  const gated: string[] = [];
  const plan = cgConfig().plan;

  // Each endpoint has its own refresh time; many viewers of one coin share the same calls.
  const T = TTL[plan];
  const [info, token] = await Promise.all([
    every(s, 'info', T.info, now, () => cg<J>(`/onchain/networks/${NET}/tokens/${coin}/info`)),
    every(s, 'token', T.token, now, () => cg<J>(`/onchain/networks/${NET}/tokens/${coin}?include=top_pools`)),
  ]);
  const ia: J = info?.data?.attributes ?? {};
  const ta: J = token?.data?.attributes ?? {};
  const supply = n(ta.normalized_total_supply) ?? 1e9;
  const pool: string | null =
    ia.launchpad_details?.migrated_destination_pool_address ??
    token?.data?.relationships?.top_pools?.data?.[0]?.id?.replace(`${NET}_`, '') ?? null;

  const holderCount = n(ia.holders?.count);
  if (holderCount != null && s.holderCounts.at(-1)?.count !== holderCount) s.holderCounts.push({ t: now, count: holderCount });
  s.holderCounts = s.holderCounts.filter((h) => h.t > now - 3 * 3600_000);

  // Our own Solana reads (holders, launch bundle, dev) run alongside CoinGecko.
  const pools = [...new Set([pool, ...((token?.data?.relationships?.top_pools?.data ?? []) as J[]).map((p) => String(p.id).replace(`${NET}_`, ''))].filter(Boolean) as string[])];
  const dev: string | null = ia.developer_address ?? null;
  const chainP: Promise<ChainView | null> = chainView(coin, { pools, dev }, now).catch(() => null);

  // Pool, candles, latest trades every refresh.
  const [poolBody, ohlcv, poolTrades, ohlcvH] = pool
    ? await Promise.all([
        every(s, 'pool', T.pool, now, () => cg<J>(`/onchain/networks/${NET}/pools/${pool}`)),
        every(s, 'ohlcv', T.ohlcv, now, () => cg<J>(`/onchain/networks/${NET}/pools/${pool}/ohlcv/minute?aggregate=1&limit=200&currency=usd&token=${coin}`)),
        every(s, 'trades', T.trades, now, () => cg<J>(`/onchain/networks/${NET}/pools/${pool}/trades`)),
        every(s, 'ohlcvH', T.ohlcvH, now, () => cg<J>(`/onchain/networks/${NET}/pools/${pool}/ohlcv/hour?aggregate=1&limit=1000&currency=usd&token=${coin}`)),
      ])
    : [null, null, null, null];
  const pa: J = poolBody?.data?.attributes ?? {};
  const fresh = ((poolTrades?.data ?? []) as J[]).map((d) => tradeFromRest(d as { attributes: J }, coin)).filter(Boolean) as Trade[];

  // Analyst-only: full history since launch (once), top holders, holder chart.
  if (!s.backfilled && !isLocked('history', now)) {
    const from = Math.floor(Date.parse(ia.launchpad_details?.completed_at ?? pa.pool_created_at ?? '') / 1000) || Math.floor(now / 1000) - 86400;
    const start = Math.max(from - 3 * 3600, Math.floor(now / 1000) - 29 * 86400); // a little before graduation to catch the curve
    s.backfilled = true; // set first so a second viewer doesn't start another backfill
    const hist = await backfill(coin, start, Math.floor(now / 1000));
    if (hist === null) { gated.push('history'); lock('history', now); }
    else s.trades = mergeTrades(s.trades, hist);
  } else if (isLocked('history', now)) gated.push('history');
  s.trades = mergeTrades(s.trades, fresh);

  const th = isLocked('holders', now)
    ? { data: null, gated: true }
    : await cgOptional<J>(`/onchain/networks/${NET}/tokens/${coin}/top_holders?holders=40`);
  if (th.gated) { gated.push('holders'); lock('holders', now); }
  let holders: Holder[] = th.data ? holdersFromRest(th.data) : [];

  const price = n(pa.base_token_price_usd) ?? n(ta.price_usd);
  const reserve = n(pa.reserve_in_usd);
  const balance = n(pa.base_token_balance);
  const poolTokens = balance ?? (reserve && price ? reserve / 2 / price : null);

  // Holder signals from the chain. Its top holders stand in for CoinGecko's when the key can't reach them.
  const cv = await chainP;
  const lastSnap = cv?.snaps.at(-1) ?? null;
  const chain = cv ? holderSignals({ now, supply, snaps: cv.snaps, exclude: cv.exclude, poolTokens: poolTokens ?? cv.poolTokens, dev, launch: cv.launch, trades: s.trades }) : null;
  if (!holders.length && lastSnap) {
    holders = Object.entries(lastSnap.bal)
      .filter(([, b]) => b > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 40)
      .map(([address, amount]) => ({ address, amount, pct: (amount / supply) * 100 }));
  }
  const launch = cv?.launch.state === 'ready' ? cv.launch.launch : null;

  const ago15 = [...s.holderCounts].reverse().find((h) => h.t <= now - 15 * 60_000)?.count ?? null;
  const minuteRows = (ohlcv?.data?.attributes?.ohlcv_list ?? []) as number[][];
  const hourRows = (ohlcvH?.data?.attributes?.ohlcv_list ?? []) as number[][];
  const candles = minuteRows.map((c) => ({ t: c[0] * 1000, open: c[1], high: c[2], low: c[3], close: c[4] }));
  // [t, open, high, low, close, volume]; a stray wick from one odd trade still counts, as on any chart
  const athPriceUsd = Math.max(0, ...hourRows.map((c) => c[2]), ...minuteRows.map((c) => c[2])) || null;

  const xray = computeXray({
    now,
    supply,
    dev: dev ?? launch?.creator ?? null,
    poolTokens,
    poolAddresses: cv ? cv.exclude : pool ? [pool] : [],
    holders,
    holderCount,
    holderCountAgo15m: ago15,
    trades: s.trades,
    candles,
    athPriceUsd,
    feedMinUsd: opts.feedMinUsd,
    historyComplete: !gated.includes('history'),
    devHoldPct: chain?.dev ? chain.dev.pct : n(ia.developer_holding_percentage),
    poolStats: {
      vol1h: n(pa.volume_usd?.h1),
      buys5m: n(pa.transactions?.m5?.buys),
      sells5m: n(pa.transactions?.m5?.sells),
    },
    launchWallets: launch ? launch.wallets.map((w) => w.owner) : undefined,
    balances: lastSnap?.bal,
    chain,
  });
  if (cv?.error) xray.notes.push(`Solana read failed on the last refresh (${cv.error}); holder changes resume on the next one.`);
  if (cv?.launch.state === 'unavailable') xray.notes.push(`Launch bundle: ${cv.launch.reason}.`);
  if (gated.includes('history')) {
    xray.notes.push('Free CoinGecko key: trades start when this page started watching, so new buyers need the full key, and "bag sold" only counts what we saw.');
  }

  const meta: CoinMeta = {
    address: coin,
    name: ia.name ?? ta.name ?? '',
    symbol: ia.symbol ?? ta.symbol ?? '',
    image: ia.image?.small ?? ia.image_url ?? null,
    dev: dev ?? launch?.creator ?? null,
    pool,
    dex: poolBody?.data?.relationships?.dex?.data?.id ?? null,
    poolCreatedAt: pa.pool_created_at ?? null,
    graduatedAt: ia.launchpad_details?.completed_at ?? null,
    liquidityUsd: reserve,
    poolTokensEstimated: balance == null && poolTokens != null,
    plan,
    gated,
    historyFrom: s.trades[0]?.t ?? null,
  };
  return { meta, xray };
}

// Every trade in [from, to] (seconds) across all pools; null when the key can't reach it.
async function backfill(coin: string, from: number, to: number, maxPages = 40): Promise<Trade[] | null> {
  const out: Trade[] = [];
  let cursor = '';
  for (let p = 0; p < maxPages; p++) {
    const r = await cgOptional<J>(
      `/onchain/networks/${NET}/tokens/${coin}/trades/range?from=${from}&to=${to}&per_page=300${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    );
    if (r.gated) return p === 0 ? null : out;
    for (const d of r.data?.data ?? []) {
      const t = tradeFromRest(d as { attributes: J }, coin);
      if (t) out.push(t);
    }
    cursor = r.data?.meta?.next_cursor ?? '';
    if (!cursor) break;
  }
  return out;
}

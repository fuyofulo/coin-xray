// Load one coin from CoinGecko and turn it into the X-ray. Server only.
// Trades and holder counts are kept in memory per coin, so each refresh adds to what we already saw.
import { cg, cgConfig, cgOptional } from './coingecko';
import { holdersFromRest, mergeTrades, tradeFromRest } from './normalize';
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
}

interface CoinState {
  trades: Trade[];
  holderCounts: { t: number; count: number }[];
  backfilled: boolean;
  static?: { info: J; token: J; fetched: number };
}
const states = new Map<string, CoinState>();
const st = (coin: string) => {
  let s = states.get(coin);
  if (!s) states.set(coin, (s = { trades: [], holderCounts: [], backfilled: false }));
  return s;
};

// Endpoints this key can't reach: skip them for an hour instead of asking every refresh.
const locked = new Map<string, number>();
const isLocked = (k: string, now: number) => (locked.get(k) ?? 0) > now;
const lock = (k: string, now: number) => locked.set(k, now + 3600_000);

const n = (v: unknown) => { const x = parseFloat(String(v ?? '')); return Number.isFinite(x) ? x : null; };

export async function loadXray(coin: string, now = Date.now()): Promise<{ meta: CoinMeta; xray: Xray }> {
  const s = st(coin);
  const gated: string[] = [];
  const plan = cgConfig().plan;

  // Info and token data change slowly: refresh at most every 60 s.
  if (!s.static || now - s.static.fetched > 60_000) {
    const [info, token] = await Promise.all([
      cg<J>(`/onchain/networks/${NET}/tokens/${coin}/info`),
      cg<J>(`/onchain/networks/${NET}/tokens/${coin}?include=top_pools`),
    ]);
    s.static = { info, token, fetched: now };
  }
  const ia: J = s.static.info?.data?.attributes ?? {};
  const ta: J = s.static.token?.data?.attributes ?? {};
  const supply = n(ta.normalized_total_supply) ?? 1e9;
  const pool: string | null =
    ia.launchpad_details?.migrated_destination_pool_address ??
    s.static.token?.data?.relationships?.top_pools?.data?.[0]?.id?.replace(`${NET}_`, '') ?? null;

  const holderCount = n(ia.holders?.count);
  if (holderCount != null) s.holderCounts.push({ t: now, count: holderCount });
  s.holderCounts = s.holderCounts.filter((h) => h.t > now - 3 * 3600_000);

  // Pool, candles, latest trades every refresh.
  const [poolBody, ohlcv, poolTrades] = pool
    ? await Promise.all([
        cg<J>(`/onchain/networks/${NET}/pools/${pool}`),
        cg<J>(`/onchain/networks/${NET}/pools/${pool}/ohlcv/minute?aggregate=1&limit=200&currency=usd&token=${coin}`),
        cg<J>(`/onchain/networks/${NET}/pools/${pool}/trades`),
      ])
    : [null, null, null];
  const pa: J = poolBody?.data?.attributes ?? {};
  const fresh = ((poolTrades?.data ?? []) as J[]).map((d) => tradeFromRest(d as { attributes: J }, coin)).filter(Boolean) as Trade[];

  // Analyst-only: full history since launch (once), top holders, holder chart.
  if (!s.backfilled && !isLocked('history', now)) {
    const from = Math.floor(Date.parse(ia.launchpad_details?.completed_at ?? pa.pool_created_at ?? '') / 1000) || Math.floor(now / 1000) - 86400;
    const start = Math.max(from - 3 * 3600, Math.floor(now / 1000) - 29 * 86400); // a little before graduation to catch the curve
    const hist = await backfill(coin, start, Math.floor(now / 1000));
    if (hist === null) { gated.push('history'); lock('history', now); }
    else s.trades = mergeTrades(s.trades, hist);
    s.backfilled = true;
  } else if (isLocked('history', now)) gated.push('history');
  s.trades = mergeTrades(s.trades, fresh);

  const th = isLocked('holders', now)
    ? { data: null, gated: true }
    : await cgOptional<J>(`/onchain/networks/${NET}/tokens/${coin}/top_holders?holders=40`);
  if (th.gated) { gated.push('holders'); lock('holders', now); }
  const holders: Holder[] = th.data ? holdersFromRest(th.data) : [];

  const price = n(pa.base_token_price_usd) ?? n(ta.price_usd);
  const reserve = n(pa.reserve_in_usd);
  const balance = n(pa.base_token_balance);
  const poolTokens = balance ?? (reserve && price ? reserve / 2 / price : null);

  const ago15 = [...s.holderCounts].reverse().find((h) => h.t <= now - 15 * 60_000)?.count ?? null;
  const candles = ((ohlcv?.data?.attributes?.ohlcv_list ?? []) as number[][]).map((c) => ({ t: c[0] * 1000, close: c[4] }));

  const xray = computeXray({
    now,
    supply,
    dev: ia.developer_address ?? null,
    poolTokens,
    poolAddresses: pool ? [pool] : [],
    holders,
    holderCount,
    holderCountAgo15m: ago15,
    trades: s.trades,
    candles,
    historyComplete: !gated.includes('history'),
    devHoldPct: n(ia.developer_holding_percentage),
    poolStats: {
      vol1h: n(pa.volume_usd?.h1),
      buys5m: n(pa.transactions?.m5?.buys),
      sells5m: n(pa.transactions?.m5?.sells),
    },
  });
  if (gated.includes('history')) {
    xray.notes.push('Free CoinGecko key: trades start when this page started watching, so launch buyers and new buyers need the full key, and "bag sold" only counts what we saw.');
  }

  const meta: CoinMeta = {
    address: coin,
    name: ia.name ?? ta.name ?? '',
    symbol: ia.symbol ?? ta.symbol ?? '',
    image: ia.image?.small ?? ia.image_url ?? null,
    dev: ia.developer_address ?? null,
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

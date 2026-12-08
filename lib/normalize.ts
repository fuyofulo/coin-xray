import type { Holder, Trade } from './types';

const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
};

// REST: /onchain/networks/{network}/tokens/{token}/trades/range, one item of `data`.
// The side is decided by which way the coin moved, not by `kind`, so a trade
// in any pool (coin as base or quote) reads the same.
export function tradeFromRest(item: { attributes: Record<string, unknown> }, coin: string): Trade | null {
  const a = item.attributes;
  const toCoin = String(a.to_token_address ?? '') === coin;
  const fromCoin = String(a.from_token_address ?? '') === coin;
  if (toCoin === fromCoin) return null;
  const side: Trade['side'] = toCoin ? 'buy' : 'sell';
  const tokens = num(toCoin ? a.to_token_amount : a.from_token_amount);
  const priceUsd = num(toCoin ? a.price_to_in_usd : a.price_from_in_usd);
  const t = Date.parse(String(a.block_timestamp ?? ''));
  if (!Number.isFinite(t) || tokens <= 0) return null;
  return {
    t,
    wallet: String(a.tx_from_address ?? ''),
    side,
    tokens,
    usd: num(a.volume_in_usd),
    priceUsd,
    tx: String(a.tx_hash ?? ''),
    pool: String(a.pool_address ?? ''),
  };
}

// WebSocket: OnchainTrade (G2) message. `to` is the pool's base token amount
// and `ty` is buy/sell of the base token; for pump.fun pools the coin is the base.
export function tradeFromStream(m: Record<string, unknown>): Trade | null {
  const tokens = num(m.to);
  const t = num(m.t);
  if (tokens <= 0 || !t || (m.ty !== 'b' && m.ty !== 's')) return null;
  return {
    t,
    wallet: String(m.txf ?? ''),
    side: m.ty === 'b' ? 'buy' : 'sell',
    tokens,
    usd: num(m.vo),
    priceUsd: num(m.pu),
    tx: String(m.tx ?? ''),
    pool: String(m.pa ?? ''),
  };
}

// REST: /onchain/networks/{network}/tokens/{token}/top_holders
export function holdersFromRest(body: { data?: { attributes?: { holders?: Record<string, unknown>[] } } }): Holder[] {
  const rows = body?.data?.attributes?.holders ?? [];
  return rows.map((h) => ({
    address: String(h.address ?? ''),
    amount: num(h.amount),
    pct: num(h.percentage),
    label: (h.label as string | null) ?? null,
  }));
}

// The same trade can arrive from REST and from the stream; keep one.
export function tradeKey(t: Trade): string {
  return `${t.tx}:${t.wallet}:${t.side}:${t.tokens}`;
}

export function mergeTrades(...lists: Trade[][]): Trade[] {
  const seen = new Map<string, Trade>();
  for (const list of lists) for (const t of list) if (!seen.has(tradeKey(t))) seen.set(tradeKey(t), t);
  return [...seen.values()].sort((a, b) => a.t - b.t);
}

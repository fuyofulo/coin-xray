// Holder signals from balance snapshots we read on Solana: what the top holders, the biggest holder,
// the launch bundle and the dev did. Pure: no I/O, no clock. Says what wallets did, never what the price will do.
import type { ChainSignals, LaunchState, Snap, Trade, WalletMove, Window2 } from './types';

const MIN = 60_000;
export const HOLDER_DEFAULTS = {
  moveMinPct: 0.1, // a balance change of at least this share of supply is listed as a move
  sellerMinPct: 0.01, // a wallet counts as a seller when it let go of at least this much
  emptyPct: 0.001, // at or below this share a wallet holds nothing
  movesKeepMs: 30 * MIN,
  maxMoves: 40,
  topRows: 20,
};

export interface HolderInput {
  now: number;
  supply: number;
  snaps: Snap[]; // oldest first
  exclude: string[]; // pools and the bonding curve: hold supply, are not wallets
  poolTokens: number | null; // coin side of the pool, for the "if it sold everything" drop
  dev: string | null;
  launch: LaunchState;
  trades: Trade[]; // tells sold from sent and bought from received
}

// Latest snapshot taken at or before t.
export function snapAt(snaps: Snap[], t: number): Snap | null {
  let s: Snap | null = null;
  for (const x of snaps) { if (x.t <= t) s = x; else break; }
  return s;
}

// Share of the pool's price lost if `tokens` were sold into a constant-product pool holding `poolTokens` (fees ignored).
export function dropIfSold(tokens: number, poolTokens: number | null): number | null {
  if (!poolTokens || poolTokens <= 0 || tokens <= 0) return null;
  const r = poolTokens / (poolTokens + tokens);
  return (1 - r * r) * 100;
}

export function holderSignals(inp: HolderInput): ChainSignals | null {
  const snaps = [...inp.snaps].sort((a, b) => a.t - b.t);
  const last = snaps.at(-1);
  if (!last) return null;
  const S = inp.supply > 0 ? inp.supply : 1;
  const pp = (x: number) => (x / S) * 100;
  const skip = new Set(inp.exclude);
  const D = HOLDER_DEFAULTS;

  const ranked = (s: Snap) =>
    Object.entries(s.bal).filter(([o, b]) => !skip.has(o) && b > 0).sort((a, b) => b[1] - a[1]).map(([o]) => o);
  const base5 = snapAt(snaps, inp.now - 5 * MIN);
  const base15 = snapAt(snaps, inp.now - 15 * MIN);
  const bal = (s: Snap | null, o: string) => (s && o in s.bal ? s.bal[o] : null);
  // Change of one wallet (or several) since a base snapshot; null when we weren't watching it then.
  const delta = (base: Snap | null, owners: string[]): number | null => {
    if (!base) return null;
    let d = 0, seen = 0;
    for (const o of owners) {
      const a = bal(base, o), b = bal(last, o);
      if (a == null || b == null) continue;
      d += b - a;
      seen++;
    }
    return seen ? pp(d) : null;
  };
  const win = (owners: string[]): Window2 => ({ d5m: delta(base5, owners), d15m: delta(base15, owners) });
  // Gross amount let go by these wallets since base, and how many of them let go.
  const out = (base: Snap | null, owners: string[]) => {
    if (!base) return { out: null, sellers: null };
    let o = 0, n = 0;
    for (const w of owners) {
      const a = bal(base, w), b = bal(last, w);
      if (a == null || b == null || b >= a) continue;
      o += a - b;
      if (pp(a - b) >= D.sellerMinPct) n++;
    }
    return { out: pp(o), sellers: n };
  };

  const launch = inp.launch.state === 'ready' ? inp.launch.launch : null;
  const bundleRank = new Map((launch?.wallets ?? []).map((w, i) => [w.owner, i + 1]));
  const dev = inp.dev ?? launch?.creator ?? null;
  const nowRank = ranked(last);
  const rankOf = new Map(nowRank.map((o, i) => [o, i + 1]));
  const tagOf = (o: string, rank?: number) =>
    o === dev ? 'DEV' : bundleRank.has(o) ? 'BUNDLE' : rank && rank <= D.topRows ? `TOP${rank}` : null;

  // ---- top 10: the wallets that were the top 10 at the start of each window --------
  const top10Now = nowRank.slice(0, 10);
  const top10Then = (base: Snap | null) => (base ? ranked(base).slice(0, 10) : []);
  const o5 = out(base5, top10Then(base5));
  const o15 = out(base15, top10Then(base15));
  const top10 = {
    pct: pp(top10Now.reduce((s, o) => s + last.bal[o], 0)),
    d5m: base5 ? delta(base5, top10Then(base5)) : null,
    d15m: base15 ? delta(base15, top10Then(base15)) : null,
    out5m: o5.out, sellers5m: o5.sellers, out15m: o15.out, sellers15m: o15.sellers,
  };

  // ---- the biggest wallet -------------------------------------------------
  const big = nowRank[0];
  const biggest = big
    ? { address: big, tag: big === dev ? 'DEV' : bundleRank.has(big) ? 'BUNDLE' : null, pct: pp(last.bal[big]), dropIfSoldPct: dropIfSold(last.bal[big], inp.poolTokens), ...win([big]) }
    : null;

  // ---- launch bundle --------------------------------------------------------
  let bundle: ChainSignals['bundle'] = null;
  if (launch) {
    const owners = launch.wallets.map((w) => w.owner).filter((o) => o !== dev);
    const held = owners.reduce((s, o) => s + (bal(last, o) ?? 0), 0);
    bundle = {
      wallets: owners.length,
      boughtPct: launch.wallets.filter((w) => w.owner !== dev).reduce((s, w) => s + w.boughtPct, 0),
      holdPct: pp(held),
      soldOut: owners.filter((o) => { const b = bal(last, o); return b != null && pp(b) <= D.emptyPct; }).length,
      sellers5m: out(base5, owners).sellers,
      ...win(owners),
    };
  }

  // ---- dev -------------------------------------------------------------------
  const devBal = dev ? bal(last, dev) : null;
  const devOut = dev && devBal != null
    ? { address: dev, pct: pp(devBal), boughtPct: launch && launch.creator === dev ? launch.creatorBoughtPct : null, ...win([dev]) }
    : null;

  // ---- moves: balance changes between consecutive snapshots, joined while they continue --------
  const moves: WalletMove[] = [];
  const open = new Map<string, WalletMove & { lastT: number }>();
  const tradesBy = (o: string, from: number, to: number, side: 'buy' | 'sell') =>
    inp.trades.reduce((s, t) => (t.wallet === o && t.side === side && t.t > from && t.t <= to ? s + t.tokens : s), 0);
  for (let i = 1; i < snaps.length; i++) {
    const a = snaps[i - 1], b = snaps[i];
    if (b.t < inp.now - D.movesKeepMs) continue;
    const rankA = new Map(ranked(a).map((o, k) => [o, k + 1]));
    for (const o of Object.keys(b.bal)) {
      if (skip.has(o) || !(o in a.bal)) continue;
      const d = b.bal[o] - a.bal[o];
      const prev = open.get(o);
      const sameWay = prev && Math.sign(prev.deltaPct) === Math.sign(d) && prev.lastT === a.t;
      if (pp(Math.abs(d)) < D.moveMinPct && !(sameWay && d !== 0)) continue;
      if (sameWay) {
        prev.deltaPct += pp(d);
        prev.nowPct = pp(b.bal[o]);
        prev.t = b.t;
        prev.lastT = b.t;
        prev.all = pp(b.bal[o]) <= D.emptyPct;
        continue;
      }
      const m = { t: b.t, lastT: b.t, start: a.t, address: o, tag: tagOf(o, rankA.get(o)) ?? 'WALLET', deltaPct: pp(d), nowPct: pp(b.bal[o]), how: 'sent' as WalletMove['how'], all: pp(b.bal[o]) <= D.emptyPct };
      open.set(o, m);
      moves.push(m);
    }
  }
  for (const m of moves as (WalletMove & { lastT: number; start: number })[]) {
    const from = m.start - 30_000, to = m.t + 30_000;
    const size = (Math.abs(m.deltaPct) / 100) * S;
    if (m.deltaPct < 0) m.how = tradesBy(m.address, from, to, 'sell') >= size / 2 ? 'sold' : 'sent';
    else m.how = tradesBy(m.address, from, to, 'buy') >= size / 2 ? 'bought' : 'received';
  }
  const cleanMoves: WalletMove[] = moves
    .filter((m) => Math.abs(m.deltaPct) >= D.moveMinPct)
    .map(({ t, address, tag, deltaPct, nowPct, how, all }) => ({ t, address, tag, deltaPct, nowPct, how, all }))
    .sort((x, y) => y.t - x.t)
    .slice(0, D.maxMoves);

  const top = nowRank.slice(0, D.topRows).map((o, i) => ({ rank: i + 1, address: o, pct: pp(last.bal[o]), tag: tagOf(o, rankOf.get(o)), ...win([o]) }));
  for (const r of top) if (r.tag?.startsWith('TOP')) r.tag = null;

  return {
    watchingMs: Math.max(0, inp.now - snaps[0].t),
    lastSnapAgoMs: Math.max(0, inp.now - last.t),
    top10,
    biggest,
    bundle,
    launch: inp.launch,
    dev: devOut,
    top,
    moves: cleanMoves,
  };
}

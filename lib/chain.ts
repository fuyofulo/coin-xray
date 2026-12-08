// Per-coin Solana reads for the holder signals, server only. Runs only for coins someone has open.
//
// - Snapshot (every ~10 s while the page polls): the 20 largest token accounts, plus every account we have tracked in
//   the last 30 min (so a holder who sells out of the top 20 is still seen), the launch wallets and the dev.
//   2-3 RPC calls.
// - Launch (once per coin, saved to disk): walk the mint's signatures back to its create transaction and read every
//   transaction in the first 10 s; whoever gained coins there is the launch bundle. ~10-60 calls, then cached forever.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { rpc, type SigInfo } from './solana';
import { indexedView } from './store';
import type { Launch, LaunchState, LaunchWallet, Snap } from './types';

const SNAP_EVERY_MS = 10_000;
const KEEP_MS = 35 * 60_000;
const TRACK_MS = 30 * 60_000;
const LAUNCH_WINDOW_S = 10;
const LAUNCH_MAX_PAGES = 40; // 40k transactions; busier coins get "too many transactions to read"
const LAUNCH_MAX_TXS = 80;
const DIR = path.join(process.cwd(), '.data', 'launch');

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const PAGE = { lane: 0 as const }; // someone is looking at this coin
const BG = { lane: 1 as const }; // launch read: before the bonded backfill, after page reads

interface Tracked { owner: string; seen: number }
interface CoinChain {
  accounts: Map<string, Tracked>; // token account → owner, last time it mattered
  snaps: Snap[];
  launch: LaunchState;
  launchStarted: boolean;
  devAccountsFor: string | null;
  busy: Promise<void> | null;
  error: string | null;
}
const coins = new Map<string, CoinChain>();
const coinState = (mint: string): CoinChain => {
  let c = coins.get(mint);
  if (!c) coins.set(mint, (c = { accounts: new Map(), snaps: [], launch: { state: 'reading' }, launchStarted: false, devAccountsFor: null, busy: null, error: null }));
  return c;
};

export interface ChainView {
  snaps: Snap[];
  launch: LaunchState;
  exclude: string[]; // owners that are pools or the bonding curve
  error: string | null;
  source: 'indexer' | 'page'; // indexer: history since the coin bonded; page: since someone opened it
  poolTokens: number | null; // coin side of the pool, when the indexer read it
}

// Read what is due for this coin and return everything we hold. Waits at most `waitMs` for a fresh snapshot.
export async function chainView(mint: string, o: { pools: string[]; dev: string | null; waitMs?: number }, now = Date.now()): Promise<ChainView> {
  // The indexer already follows most fresh graduates: use its history (from the moment the coin bonded) when it has it.
  const ix = indexedView(mint, now);
  if (ix) return { snaps: ix.snaps, launch: ix.launch, exclude: [...new Set([...o.pools, ...ix.exclude])], error: null, source: 'indexer', poolTokens: ix.poolTokens };
  const c = coinState(mint);
  if (!c.launchStarted) {
    c.launchStarted = true;
    readLaunch(mint, o.pools)
      .then((l) => { c.launch = l; if (l.state === 'ready') track(c, l.launch, now); })
      .catch((e) => { c.launch = { state: 'unavailable', reason: `chain read failed: ${e instanceof Error ? e.message : e}` }; c.launchStarted = false; });
  }
  const last = c.snaps.at(-1);
  if (!c.busy && (!last || now - last.t >= SNAP_EVERY_MS)) {
    c.busy = snapshot(mint, c, o.dev)
      .then(() => { c.error = null; })
      .catch((e) => { c.error = e instanceof Error ? e.message : String(e); })
      .finally(() => { c.busy = null; });
  }
  if (c.busy) await Promise.race([c.busy, new Promise((r) => setTimeout(r, o.waitMs ?? (last ? 2500 : 8000)))]);
  const launch = c.launch.state === 'ready' ? c.launch.launch : null;
  return { snaps: c.snaps, launch: c.launch, exclude: [...o.pools, ...(launch?.curve ? [launch.curve] : [])], error: c.error, source: 'page', poolTokens: null };
}

function track(c: CoinChain, l: Launch, now: number) {
  // Launch wallets and the creator stay tracked for as long as the coin is open.
  for (const w of l.wallets) for (const a of w.accounts) c.accounts.set(a, { owner: w.owner, seen: Infinity });
  for (const a of l.creatorAccounts) c.accounts.set(a, { owner: l.creator, seen: Infinity });
  void now;
}

async function snapshot(mint: string, c: CoinChain, dev: string | null) {
  const now = Date.now();
  if (dev && c.devAccountsFor !== dev) {
    const r = await rpc<{ value: { pubkey: string }[] }>('getTokenAccountsByOwner', [dev, { mint }, { encoding: 'jsonParsed' }], PAGE);
    for (const a of r.value) c.accounts.set(a.pubkey, { owner: dev, seen: Infinity });
    c.devAccountsFor = dev;
  }
  const largest = await rpc<{ value: { address: string; uiAmount: number | null }[] }>('getTokenLargestAccounts', [mint, { commitment: 'confirmed' }], PAGE);
  for (const v of largest.value) {
    const t = c.accounts.get(v.address);
    if (t) t.seen = Math.max(t.seen, now);
    else c.accounts.set(v.address, { owner: '', seen: now });
  }
  for (const [a, t] of c.accounts) if (t.seen < now - TRACK_MS) c.accounts.delete(a);
  const list = [...c.accounts.keys()];
  const bal: Record<string, number> = {};
  for (let i = 0; i < list.length; i += 100) {
    const chunk = list.slice(i, i + 100);
    const r = await rpc<{ value: (J | null)[] }>('getMultipleAccounts', [chunk, { encoding: 'jsonParsed', commitment: 'confirmed' }], PAGE);
    r.value.forEach((acc, k) => {
      const t = c.accounts.get(chunk[k])!;
      const info = acc?.data?.parsed?.info;
      if (info?.owner) t.owner = info.owner;
      if (!t.owner) return; // never seen and already closed
      bal[t.owner] = (bal[t.owner] ?? 0) + (info ? Number(info.tokenAmount?.uiAmount ?? 0) : 0); // closed account = 0
    });
  }
  if (dev && !(dev in bal)) bal[dev] = 0; // no token account left: holds nothing
  c.snaps.push({ t: now, bal });
  c.snaps = c.snaps.filter((s) => s.t >= now - KEEP_MS);
}

// ---- launch ----------------------------------------------------------------------------------

export async function readLaunch(mint: string, pools: string[]): Promise<LaunchState> {
  const file = path.join(DIR, `${mint}.json`);
  try { return JSON.parse(readFileSync(file, 'utf8')) as LaunchState; } catch { /* not read yet */ }

  let before: string | undefined;
  let oldest: SigInfo[] = []; // the last two pages: the first seconds can straddle a page edge
  for (let page = 0; ; page++) {
    if (page >= LAUNCH_MAX_PAGES) {
      return { state: 'unavailable', reason: `more than ${LAUNCH_MAX_PAGES}k transactions: too many to walk back on a free node` };
    }
    const sigs = await rpc<SigInfo[]>('getSignaturesForAddress', [mint, { limit: 1000, before }], BG);
    oldest = [...oldest.slice(-1000), ...sigs];
    if (sigs.length < 1000) break;
    before = sigs[sigs.length - 1].signature;
  }
  const first = oldest[oldest.length - 1];
  if (!first?.blockTime) return { state: 'unavailable', reason: 'no block time on the first transaction' };
  const early = oldest
    .filter((s) => s.blockTime != null && s.blockTime - first.blockTime! <= LAUNCH_WINDOW_S && !s.err)
    .reverse()
    .slice(0, LAUNCH_MAX_TXS);

  const skip = new Set(pools);
  let creator = '';
  let curve: string | null = null;
  const gains = new Map<string, { amount: number; accounts: Set<string> }>();
  let supply = 1e9;
  for (const s of early) {
    const tx = await rpc<J | null>('getTransaction', [s.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }], BG);
    if (!tx || tx.meta?.err) continue;
    const keys: string[] = (tx.transaction?.message?.accountKeys ?? []).map((k: J | string) => (typeof k === 'string' ? k : k.pubkey));
    const pre = new Map<number, number>();
    for (const b of tx.meta?.preTokenBalances ?? []) if (b.mint === mint) pre.set(b.accountIndex, Number(b.uiTokenAmount?.uiAmount ?? 0));
    const post = (tx.meta?.postTokenBalances ?? []).filter((b: J) => b.mint === mint);
    if (s === early[0]) {
      creator = keys[0];
      // The curve is the largest holder after create that isn't the creator.
      const c = post.filter((b: J) => b.owner !== creator).sort((a: J, b: J) => Number(b.uiTokenAmount?.uiAmount ?? 0) - Number(a.uiTokenAmount?.uiAmount ?? 0))[0];
      curve = c?.owner ?? null;
      const total = post.reduce((x: number, b: J) => x + Number(b.uiTokenAmount?.uiAmount ?? 0), 0);
      if (total > 0) supply = total; // create mints the whole supply into the curve and the creator's buy
    }
    for (const b of post) {
      const d = Number(b.uiTokenAmount?.uiAmount ?? 0) - (pre.get(b.accountIndex) ?? 0);
      if (!b.owner || d === 0) continue;
      const g = gains.get(b.owner) ?? { amount: 0, accounts: new Set<string>() };
      g.amount += d;
      if (d > 0 && keys[b.accountIndex]) g.accounts.add(keys[b.accountIndex]);
      gains.set(b.owner, g);
    }
  }
  if (!creator) return { state: 'unavailable', reason: 'create transaction not readable' };
  const pct = (x: number) => (x / supply) * 100;
  const wallets: LaunchWallet[] = [...gains.entries()]
    .filter(([o, g]) => o !== creator && o !== curve && !skip.has(o) && g.amount > 0 && g.accounts.size)
    .map(([o, g]) => ({ owner: o, accounts: [...g.accounts], boughtPct: pct(g.amount) }))
    .filter((w) => w.boughtPct >= 0.001)
    .sort((a, b) => b.boughtPct - a.boughtPct);
  const cg = gains.get(creator);
  const launch: Launch = {
    t0: first.blockTime * 1000,
    creator,
    creatorAccounts: cg ? [...cg.accounts] : [],
    creatorBoughtPct: cg ? Math.max(0, pct(cg.amount)) : 0,
    curve,
    windowS: LAUNCH_WINDOW_S,
    wallets,
    txs: early.length,
  };
  const out: LaunchState = { state: 'ready', launch };
  try { mkdirSync(DIR, { recursive: true }); writeFileSync(file, JSON.stringify(out)); } catch { /* read-only host: keep in memory */ }
  return out;
}

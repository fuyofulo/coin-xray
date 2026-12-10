// The bonded list: every pump.fun coin that graduated in the last BONDED_HOURS, newest first.
// Discovery comes from Solana (lib/solana.ts): each graduation's own transaction gives the coin, its pool and the
// pool's opening deposit, so we know the market cap at the moment it bonded. Live numbers come from CoinGecko,
// 30 pools per call, refreshed newest-first so the free key stays inside its daily cap.
//
// State is one JSON file in development (.data/bonded.json). On a serverless host it lives only as long as the
// instance; a shared store replaces the file when we deploy.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { cg, cgUsage } from './coingecko';
import { getTx, openingPrice, parseGraduation, PUMP_AUTHORITY, signaturesFor, USDC, WSOL, type Graduation, type SigInfo } from './solana';

const HOURS = () => parseFloat(process.env.BONDED_HOURS || '24');
const FILE = () => process.env.BONDED_STORE_FILE || '.data/bonded.json';
const HEAD_EVERY_MS = 8_000;

export interface Live {
  at: number; // when CoinGecko was read
  sym: string | null;
  name: string | null;
  img: string | null;
  quoteSym: string | null;
  mcap: number | null;
  liq: number | null;
  vol5m: number | null;
  vol1h: number | null;
  vol24h: number | null;
  chg5m: number | null;
  chg1h: number | null;
  buys1h: number | null;
  sells1h: number | null;
  traders1h: number | null;
  missing?: boolean; // CoinGecko has not indexed the pool yet
}

interface Store {
  grads: Graduation[]; // newest first, one per coin
  newestSig: string | null;
  oldestSig: string | null; // backfill cursor
  oldestT: number | null; // block time at the cursor
  coveredFrom: number | null; // every graduation since this time is in `grads`
  pendingNew: SigInfo[];
  pendingOld: SigInfo[];
  scanned: number; // transactions read
  live: Record<string, Live>; // by pool
  sol: { usd: number; at: number } | null;
}

const empty = (): Store => ({ grads: [], newestSig: null, oldestSig: null, oldestT: null, coveredFrom: null, pendingNew: [], pendingOld: [], scanned: 0, live: {}, sol: null });

let store: Store | null = null;
function load(): Store {
  if (store) return store;
  try {
    store = { ...empty(), ...JSON.parse(readFileSync(FILE(), 'utf8')) };
  } catch {
    store = empty();
  }
  return store!;
}
let saveTimer: ReturnType<typeof setTimeout> | null = null;
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      mkdirSync(dirname(FILE()), { recursive: true });
      writeFileSync(FILE(), JSON.stringify(store));
    } catch { /* read-only host: memory only */ }
  }, 1000);
}

const n = (v: unknown) => { const x = parseFloat(String(v ?? '')); return Number.isFinite(x) ? x : null; };

// --- Solana: find graduations ---

function addGraduation(s: Store, g: Graduation) {
  if (s.grads.some((x) => x.mint === g.mint)) return;
  s.grads.push(g);
  s.grads.sort((a, b) => b.t - a.t);
}

function prune(s: Store, now: number) {
  const cut = now - (HOURS() + 1) * 3600_000;
  s.grads = s.grads.filter((g) => g.t >= cut);
  const pools = new Set(s.grads.map((g) => g.pool));
  for (const p of Object.keys(s.live)) if (!pools.has(p)) delete s.live[p];
}

let lastHead = 0;
async function syncHead(s: Store, now: number) {
  if (now - lastHead < HEAD_EVERY_MS) return;
  lastHead = now;
  const fresh: SigInfo[] = [];
  let before: string | undefined;
  let gap = !s.newestSig; // first run: one page, the rest comes from backfill
  for (let page = 0; ; page++) {
    const sigs = await signaturesFor(PUMP_AUTHORITY, { until: s.newestSig ?? undefined, before, limit: 100 });
    fresh.push(...sigs);
    if (sigs.length < 100 || gap) break;
    if (page === 4) { gap = true; break; } // closed for hours: restart the history walk from here
    before = sigs[sigs.length - 1].signature;
  }
  if (!fresh.length) return;
  const known = new Set([...s.pendingNew, ...s.pendingOld].map((x) => x.signature));
  s.pendingNew.unshift(...fresh.filter((x) => !x.err && !known.has(x.signature)));
  if (gap) {
    s.pendingOld = [];
    s.coveredFrom = null;
    const last = fresh[fresh.length - 1];
    s.oldestSig = last.signature;
    s.oldestT = (last.blockTime ?? 0) * 1000;
  }
  s.newestSig = fresh[0].signature;
}

async function readSig(s: Store, x: SigInfo) {
  const tx = await getTx(x.signature);
  s.scanned++;
  const g = tx && parseGraduation(tx, x.signature);
  if (g) addGraduation(s, g);
}

async function backfillPage(s: Store, now: number) {
  if (!s.oldestSig || (s.oldestT ?? 0) < now - HOURS() * 3600_000) return false;
  const sigs = await signaturesFor(PUMP_AUTHORITY, { before: s.oldestSig, limit: 100 });
  if (!sigs.length) return false;
  s.pendingOld.push(...sigs.filter((x) => !x.err));
  const last = sigs[sigs.length - 1];
  s.oldestSig = last.signature;
  s.oldestT = (last.blockTime ?? 0) * 1000;
  return true;
}

let running: Promise<void> | null = null;

// One bounded round of work: new signatures first, then older ones. Safe to call often; only one runs at a time.
export function syncBonded(budgetMs: number): Promise<void> {
  if (running) return running;
  running = (async () => {
    const s = load();
    const t0 = Date.now();
    const left = () => budgetMs - (Date.now() - t0);
    try {
      await syncHead(s, t0);
      while (left() > 0 && s.pendingNew.length) await readSig(s, s.pendingNew.shift()!);
      if (!s.pendingNew.length && s.coveredFrom == null && s.oldestT != null) s.coveredFrom = s.oldestT;
      while (left() > 0) {
        if (!s.pendingOld.length && !(await backfillPage(s, Date.now()))) break;
        const x = s.pendingOld.shift();
        if (!x) break;
        await readSig(s, x);
        if (!s.pendingNew.length && x.blockTime) s.coveredFrom = Math.min(s.coveredFrom ?? Infinity, x.blockTime * 1000);
      }
      prune(s, Date.now());
    } finally {
      save();
      running = null;
    }
  })();
  return running;
}

// --- CoinGecko: live numbers per pool ---

// How long a row's numbers stay fresh: young coins move fastest.
export function ttlMs(ageMs: number, missing = false) {
  if (missing) return ageMs < 10 * 60_000 ? 30_000 : 5 * 60_000;
  if (ageMs < 3600_000) return 60_000;
  if (ageMs < 6 * 3600_000) return 3 * 60_000;
  return 10 * 60_000;
}

interface CgPool {
  attributes: Record<string, unknown> & {
    address: string; name?: string; market_cap_usd?: string | null; fdv_usd?: string | null; reserve_in_usd?: string | null;
    volume_usd?: Record<string, string | null>; price_change_percentage?: Record<string, string | null>;
    transactions?: Record<string, { buys: number | null; sells: number | null; unique_traders?: number | null }>;
  };
  relationships?: { base_token?: { data?: { id: string } } };
}
interface CgToken { id: string; attributes: { symbol?: string; name?: string; image_url?: string | null } }

export function liveFromPool(p: CgPool, tokens: Map<string, CgToken>, at: number): Live {
  const a = p.attributes;
  const tok = tokens.get(p.relationships?.base_token?.data?.id ?? '')?.attributes;
  const img = tok?.image_url && tok.image_url !== 'missing.png' ? tok.image_url : null;
  return {
    at,
    sym: tok?.symbol ?? a.name?.split(' / ')[0] ?? null,
    name: tok?.name ?? null,
    img,
    quoteSym: a.name?.split(' / ')[1] ?? null,
    mcap: n(a.market_cap_usd) ?? n(a.fdv_usd),
    liq: n(a.reserve_in_usd),
    vol5m: n(a.volume_usd?.m5),
    vol1h: n(a.volume_usd?.h1),
    vol24h: n(a.volume_usd?.h24),
    chg5m: n(a.price_change_percentage?.m5),
    chg1h: n(a.price_change_percentage?.h1),
    buys1h: a.transactions?.h1?.buys ?? null,
    sells1h: a.transactions?.h1?.sells ?? null,
    traders1h: a.transactions?.h1?.unique_traders ?? null,
  };
}

// The list gets its own share of the daily CoinGecko cap, so a home tab left open all day can't starve the coin
// pages: at most LIST_CALLS_PER_HOUR (default 60) and never past the cap minus COIN_PAGE_RESERVE (default 1,000).
const listCalls: number[] = [];
function listBudget(now: number) {
  while (listCalls.length && listCalls[0] < now - 3600_000) listCalls.shift();
  const perHour = parseInt(process.env.LIST_CALLS_PER_HOUR || '60', 10);
  const u = cgUsage();
  const reserve = parseInt(process.env.COIN_PAGE_RESERVE || '1000', 10);
  return Math.max(0, Math.min(perHour - listCalls.length, u.cap - reserve - u.calls));
}

let refreshing: Promise<void> | null = null;
export function refreshLive(maxCalls: number): Promise<void> {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const s = load();
    const now = Date.now();
    maxCalls = Math.min(maxCalls, listBudget(now));
    try {
      if (maxCalls > 0 && (!s.sol || now - s.sol.at > 5 * 60_000)) {
        listCalls.push(now);
        maxCalls--;
        const j = await cg<{ solana?: { usd?: number } }>('/simple/price?ids=solana&vs_currencies=usd');
        if (j.solana?.usd) s.sol = { usd: j.solana.usd, at: now };
      }
      const stale = s.grads.filter((g) => {
        const l = s.live[g.pool];
        return !l || now - l.at > ttlMs(now - g.t, l.missing) * (kindOf(g) === 'standard' ? 1 : 5);
      });
      for (let i = 0; i < maxCalls && i * 30 < stale.length; i++) {
        const batch = stale.slice(i * 30, i * 30 + 30);
        listCalls.push(now);
        const j = await cg<{ data?: CgPool[]; included?: CgToken[] }>(
          `/onchain/networks/solana/pools/multi/${batch.map((g) => g.pool).join(',')}?include=base_token`,
        );
        const tokens = new Map((j.included ?? []).map((t) => [t.id, t]));
        const got = new Map((j.data ?? []).map((p) => [p.attributes.address, p]));
        for (const g of batch) {
          const p = got.get(g.pool);
          s.live[g.pool] = p ? liveFromPool(p, tokens, now) : { ...(s.live[g.pool] ?? blank()), at: now, missing: true };
        }
      }
    } finally {
      save();
      refreshing = null;
    }
  })();
  return refreshing;
}

const blank = (): Live => ({ at: 0, sym: null, name: null, img: null, quoteSym: null, mcap: null, liq: null, vol5m: null, vol1h: null, vol24h: null, chg5m: null, chg1h: null, buys1h: null, sells1h: null, traders1h: null });

// --- what the page gets ---

export interface BondedRow extends Live {
  mint: string;
  pool: string;
  quote: string;
  bondedAt: number;
  bondMcap: number | null; // USD, from the pool's opening deposit (SOL and USDC pairs)
  kind: BondKind;
}

// standard: the curve filled the usual way (~85 SOL into the pool). near-zero: the same migration with almost nothing
// in the pool (opens at a few dollars of market cap). pair: quoted in another token, no USD price at bond.
export type BondKind = 'standard' | 'nearzero' | 'pair';
export function kindOf(g: Graduation): BondKind {
  if (g.quote === WSOL) return Number(g.quoteIn) / 1e9 >= 50 ? 'standard' : 'nearzero';
  if (g.quote === USDC) return (bondMcapUsd(g, null) ?? 0) >= 5000 ? 'standard' : 'nearzero';
  return 'pair';
}

export function bondMcapUsd(g: Graduation, solUsd: number | null): number | null {
  if (g.quote === WSOL) { const p = openingPrice(g, 9); return p != null && solUsd ? p * 1e9 * solUsd : null; }
  if (g.quote === USDC) { const p = openingPrice(g, 6); return p != null ? p * 1e9 : null; }
  return null;
}

export function bondedSnapshot(now = Date.now()) {
  const s = load();
  const cut = now - HOURS() * 3600_000;
  const rows: BondedRow[] = s.grads
    .filter((g) => g.t >= cut)
    .map((g) => ({ ...(s.live[g.pool] ?? blank()), mint: g.mint, pool: g.pool, quote: g.quote, bondedAt: g.t, bondMcap: bondMcapUsd(g, s.sol?.usd ?? null), kind: kindOf(g) }));
  return {
    rows,
    hours: HOURS(),
    coveredFrom: s.coveredFrom != null ? Math.max(s.coveredFrom, cut) : null,
    complete: s.coveredFrom != null && s.coveredFrom <= cut,
    pending: s.pendingNew.length + s.pendingOld.length,
    scanned: s.scanned,
    solUsd: s.sol?.usd ?? null,
  };
}

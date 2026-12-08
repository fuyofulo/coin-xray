// The indexer's store: one SQLite file (node:sqlite) written by indexer/index.ts and read by the web app.
//
//   coins     every pump.fun graduate the indexer follows: pool, vaults, launch facts, latest pool reserves, live/dead
//   accounts  token accounts we read for each coin: launch wallets, the dev, the 20 largest, the pool vaults
//   balances  one row each time a wallet's balance of the coin changes (owner-level, coin units); amount -1 = we
//             stopped watching that wallet
//   events    a wallet let go of / took in at least 0.1% of supply between two reads, with its tag at the time
//
// Dead coins stop being read at once and are deleted, with all their rows, by the daily prune.
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import type { LaunchState, Snap } from './types';

export const DB_FILE = () => process.env.XRAY_DB || path.join(process.cwd(), '.data', 'xray.db');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS coins (
  mint TEXT PRIMARY KEY,
  pool TEXT NOT NULL,
  quote TEXT NOT NULL,
  bonded_at INTEGER NOT NULL,
  sig TEXT,
  base_in TEXT,
  quote_in TEXT,
  base_vault TEXT,
  quote_vault TEXT,
  state TEXT NOT NULL DEFAULT 'live',
  dead_at INTEGER,
  dead_why TEXT,
  launch TEXT,
  pool_base REAL,
  pool_quote REAL,
  mcap_q REAL,
  bond_mcap_q REAL,
  low_since INTEGER,
  last_trade INTEGER,
  polled_at INTEGER,
  top_at INTEGER,
  added_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS coins_state ON coins(state, bonded_at);
CREATE TABLE IF NOT EXISTS accounts (
  account TEXT PRIMARY KEY,
  mint TEXT NOT NULL,
  owner TEXT,
  role TEXT NOT NULL,
  amount REAL,
  seen INTEGER
);
CREATE INDEX IF NOT EXISTS accounts_mint ON accounts(mint);
CREATE TABLE IF NOT EXISTS balances (
  mint TEXT NOT NULL,
  owner TEXT NOT NULL,
  t INTEGER NOT NULL,
  amount REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS balances_mint_t ON balances(mint, t);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  mint TEXT NOT NULL,
  t INTEGER NOT NULL,
  owner TEXT NOT NULL,
  tag TEXT NOT NULL,
  delta_pct REAL NOT NULL,
  now_pct REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS events_mint_t ON events(mint, t);
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
`;

export function openStore(file = DB_FILE(), readOnly = false): DatabaseSync {
  if (!readOnly) mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file, { readOnly });
  if (!readOnly) {
    db.exec('PRAGMA auto_vacuum = INCREMENTAL;'); // only takes effect on a new file; lets the prune hand space back
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    db.exec(SCHEMA);
  }
  db.exec('PRAGMA busy_timeout = 2000;');
  return db;
}

export const getMeta = (db: DatabaseSync, k: string) => (db.prepare('SELECT v FROM meta WHERE k = ?').get(k) as { v: string } | undefined)?.v ?? null;
export const setMeta = (db: DatabaseSync, k: string, v: string) => db.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, v);

// ---- reading, for the web app ------------------------------------------------------------------

let reader: DatabaseSync | null = null;
let readerTried = 0;
function readDb(): DatabaseSync | null {
  if (reader) return reader;
  const now = Date.now();
  if (now - readerTried < 30_000) return null;
  readerTried = now;
  if (!existsSync(DB_FILE())) return null;
  try { reader = openStore(DB_FILE(), true); } catch { reader = null; }
  return reader;
}

interface CoinRow {
  mint: string; pool: string; quote: string; bonded_at: number; state: string; launch: string | null;
  pool_base: number | null; polled_at: number | null;
}

export interface IndexedView {
  snaps: Snap[];
  launch: LaunchState;
  exclude: string[];
  error: string | null;
  poolTokens: number | null;
  polledAt: number;
}

const KEEP_MS = 35 * 60_000;
const STALE_MS = 3 * 60_000;

// Rebuild balance snapshots from change rows: one at the start of the window, one per change, one at the last read.
export function snapsFromRows(base: { owner: string; amount: number }[], rows: { owner: string; t: number; amount: number }[], startT: number, lastT: number): Snap[] {
  const bal: Record<string, number> = {};
  for (const r of base) if (r.amount >= 0) bal[r.owner] = r.amount;
  const snaps: Snap[] = [{ t: startT, bal: { ...bal } }];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.amount < 0) delete bal[r.owner];
    else bal[r.owner] = r.amount;
    if (i === rows.length - 1 || rows[i + 1].t !== r.t) {
      if (snaps.at(-1)!.t === r.t) snaps.at(-1)!.bal = { ...bal };
      else snaps.push({ t: r.t, bal: { ...bal } });
    }
  }
  if (lastT > snaps.at(-1)!.t) snaps.push({ t: lastT, bal: { ...bal } });
  return snaps;
}

// The indexer's last status line (written every minute), or null when it isn't running.
export function indexerStatus(now = Date.now()): { at: number; live: number; dead: number; events1h: number; running: boolean } | null {
  const db = readDb();
  if (!db) return null;
  try {
    const v = getMeta(db, 'status');
    if (!v) return null;
    const s = JSON.parse(v);
    return { at: s.at, live: s.live, dead: s.dead, events1h: s.events1h, running: now - s.at < 3 * 60_000 };
  } catch {
    return null;
  }
}

// How much of the supply a group of watched wallets let go of, from their move events. Tokens that went from one
// watched wallet to another in the same read (one wallet gathering from many) didn't leave: each outflow counts only
// the part not matched by inflow to watched wallets at that moment.
export interface MoveEv { t: number; owner: string; tag: string; delta_pct: number }
export function letGo(es: MoveEv[], pick: (tag: string) => boolean): { pct: number; wallets: number } {
  const kept = new Map<number, number>(); // read time → share of the outflow that really left
  for (const t of new Set(es.map((e) => e.t))) {
    const at = es.filter((e) => e.t === t);
    const out = -at.filter((e) => e.delta_pct < 0).reduce((x, e) => x + e.delta_pct, 0);
    const inn = at.filter((e) => e.delta_pct > 0).reduce((x, e) => x + e.delta_pct, 0);
    kept.set(t, out > 0 ? Math.max(0, 1 - inn / out) : 0);
  }
  const sel = es.filter((e) => pick(e.tag) && e.delta_pct < 0 && kept.get(e.t)! > 0);
  return { pct: Math.max(0, -sel.reduce((x, e) => x + e.delta_pct * kept.get(e.t)!, 0)), wallets: new Set(sel.map((e) => e.owner)).size };
}

// One line per coin for the bonded list: the most notable wallet move of the last 15 min, else what the launch
// bundle still holds. "Let go" = sold or sent away; the coin page tells the two apart.
export interface ListSignal {
  state: 'live' | 'dead';
  text: string | null;
  tone: 'sell' | 'buy' | 'dim';
}
let listCache: { at: number; v: Record<string, ListSignal> } | null = null;
export function listSignals(now = Date.now()): Record<string, ListSignal> {
  if (listCache && now - listCache.at < 5_000) return listCache.v;
  const db = readDb();
  const out: Record<string, ListSignal> = {};
  if (!db) return out;
  try {
    const coins = db.prepare('SELECT mint, state, launch FROM coins').all() as { mint: string; state: string; launch: string | null }[];
    const ev = db.prepare('SELECT mint, t, owner, tag, delta_pct FROM events WHERE t > ?').all(now - 15 * 60_000) as { mint: string; t: number; owner: string; tag: string; delta_pct: number }[];
    const latest = db.prepare(`SELECT mint, owner, amount FROM (
        SELECT mint, owner, amount, ROW_NUMBER() OVER (PARTITION BY mint, owner ORDER BY t DESC) AS rn FROM balances
      ) WHERE rn = 1 AND amount >= 0`).all() as { mint: string; owner: string; amount: number }[];
    const bal = new Map<string, Map<string, number>>();
    for (const r of latest) { if (!bal.has(r.mint)) bal.set(r.mint, new Map()); bal.get(r.mint)!.set(r.owner, r.amount); }
    const byMint = new Map<string, typeof ev>();
    for (const e of ev) { if (!byMint.has(e.mint)) byMint.set(e.mint, []); byMint.get(e.mint)!.push(e); }
    const f = (v: number) => (v >= 10 || v < 0.05 ? v.toFixed(0) : v.toFixed(1));
    for (const c of coins) {
      if (c.state !== 'live') { out[c.mint] = { state: 'dead', text: null, tone: 'dim' }; continue; }
      const es = byMint.get(c.mint) ?? [];
      const out15 = (pick: (tag: string) => boolean) => letGo(es, pick);
      const dev = out15((t) => t === 'DEV');
      const bun = out15((t) => t === 'BUNDLE');
      const top = out15((t) => t.startsWith('TOP'));
      let s: ListSignal = { state: 'live', text: null, tone: 'dim' };
      if (dev.pct >= 0.1) s = { state: 'live', text: `dev let go ${f(dev.pct)}% · 15m`, tone: 'sell' };
      else if (bun.pct >= 0.1) s = { state: 'live', text: `${bun.wallets} bundle wallet${bun.wallets > 1 ? 's' : ''} let go ${f(bun.pct)}% · 15m`, tone: 'sell' };
      else if (top.pct >= 0.1) s = { state: 'live', text: `${top.wallets} top holder${top.wallets > 1 ? 's' : ''} let go ${f(top.pct)}% · 15m`, tone: 'sell' };
      else if (c.launch) {
        const l = JSON.parse(c.launch) as LaunchState;
        if (l.state === 'ready') {
          const ws = l.launch.wallets.filter((w) => w.owner !== l.launch.creator);
          const bought = ws.reduce((x, w) => x + w.boughtPct, 0);
          const m = bal.get(c.mint);
          const held = ws.reduce((x, w) => x + (m?.get(w.owner) ?? 0), 0) / 1e7; // coin units → % of 1B supply
          if (ws.length && ws.some((w) => m?.has(w.owner))) s ={ state: 'live', text: `launch bundle got ${f(bought)}% · holds ${f(held)}%`, tone: 'dim' };
        }
      }
      out[c.mint] = s;
    }
  } catch { /* store busy or missing: no column */ }
  listCache = { at: now, v: out };
  return out;
}

// What the indexer holds for a coin, shaped like a live chain read. Null when the coin isn't followed (or is stale).
export function indexedView(mint: string, now = Date.now()): IndexedView | null {
  const db = readDb();
  if (!db) return null;
  try {
    const c = db.prepare('SELECT mint, pool, quote, bonded_at, state, launch, pool_base, polled_at FROM coins WHERE mint = ?').get(mint) as CoinRow | undefined;
    if (!c || c.state !== 'live' || !c.polled_at || now - c.polled_at > STALE_MS) return null;
    const from = now - KEEP_MS;
    const base = db.prepare(`SELECT owner, amount FROM (
        SELECT owner, amount, ROW_NUMBER() OVER (PARTITION BY owner ORDER BY t DESC) AS rn FROM balances WHERE mint = ? AND t < ?
      ) WHERE rn = 1`).all(mint, from) as { owner: string; amount: number }[];
    const rows = db.prepare('SELECT owner, t, amount FROM balances WHERE mint = ? AND t >= ? ORDER BY t').all(mint, from) as { owner: string; t: number; amount: number }[];
    const first = db.prepare('SELECT MIN(t) AS t FROM balances WHERE mint = ?').get(mint) as { t: number | null };
    const startT = Math.max(from, first.t ?? c.polled_at);
    const launch: LaunchState = c.launch ? JSON.parse(c.launch) : { state: 'reading' };
    const curve = launch.state === 'ready' ? launch.launch.curve : null;
    return {
      snaps: snapsFromRows(base, rows, startT, c.polled_at),
      launch,
      exclude: [c.pool, ...(curve ? [curve] : [])],
      error: null,
      poolTokens: c.pool_base,
      polledAt: c.polled_at,
    };
  } catch {
    return null;
  }
}

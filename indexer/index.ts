// Coin X-ray indexer: follows every pump.fun coin from the moment it bonds, on free Solana RPC, and writes what its
// wallets do into the store (lib/store.ts) so any coin page opens with history already there.
//
//   discovery  pump.fun's migration authority signs every graduation; its new signatures are read every 10 s
//   launch     once per coin: who got the coin in its first 10 s (lib/chain.ts readLaunch)
//   balances   every 15-60 s: the launch wallets, the dev, the 20 largest holders and the two pool vaults, read in
//              batches of 100 accounts; a change is stored, a change of 0.1% of supply or more is also an event
//   dead       a coin whose market cap stays under 15% of its bond market cap for 15 min (at once if it is over an
//              hour old when first read), or that has had no trade for 2 h, stops being read; the daily prune
//              deletes it and everything stored for it
//
// Run: npx tsx indexer/index.ts            (SOLANA_POLL_URL: optional second node for balance reads; it must take
//                                           100 accounts per call — publicnode's free tier takes only 10)
//      npx tsx indexer/index.ts --prune-now
import { unlinkSync } from 'node:fs';
import path from 'node:path';
import { readLaunch } from '../lib/chain';
import { HOLDER_DEFAULTS } from '../lib/holders';
import { kindOf } from '../lib/bonded';
import { getTx, openingPrice, parseGraduation, PUMP_AUTHORITY, rpc, rpcQueued, rpcUsage, signaturesFor, WSOL, type Graduation, type SigInfo } from '../lib/solana';
import { getMeta, openStore, setMeta } from '../lib/store';
import type { LaunchState } from '../lib/types';


const MIN = 60_000;
const BACKFILL_H = parseFloat(process.env.INDEX_BACKFILL_H || '24');
const DAILY_BYTES_CAP = parseFloat(process.env.INDEX_DAILY_GB || '4') * 1e9; // over this, every read slows down 4x
const DEAD_FRACTION = 0.15;
const DEAD_LOW_MS = 15 * MIN;
const DEAD_QUIET_MS = 2 * 3600_000;
const PRUNE_EVERY_MS = 24 * 3600_000;
const COMPACT_EVERY_MS = 3600_000;
const KEEP_HISTORY_MS = 2 * 3600_000; // older balance rows collapse to the latest per wallet
const TOP_N = 20;
const TOP_DROP_MS = 30 * MIN; // a wallet out of the top 20 this long stops being read (launch wallets and dev stay)
const DECIMALS = 6;
const LAUNCH_DIR = path.join(process.cwd(), '.data', 'launch');

const db = openStore();
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ---- coins ----------------------------------------------------------------------------------------

interface Acc { account: string; owner: string | null; role: 'vault' | 'launch' | 'dev' | 'top'; amount: number | null; seen: number }
interface Coin {
  mint: string; pool: string; quote: string; bondedAt: number; baseIn: string; quoteIn: string;
  baseVault: string | null; quoteVault: string | null;
  launch: LaunchState | null; launchBusy: boolean;
  poolBase: number | null; poolQuote: number | null; bondMcapQ: number | null;
  lowSince: number | null; lastTrade: number | null; polledAt: number; topAt: number;
  accounts: Map<string, Acc>;
  owners: Map<string, number>; // last stored balance per wallet
}
const coins = new Map<string, Coin>();

const cadence = (c: Coin, now: number) => {
  const age = now - c.bondedAt;
  const ms = age < 3600_000 ? 15_000 : age < 6 * 3600_000 ? 30_000 : 60_000;
  return rpcUsage.bytes > DAILY_BYTES_CAP ? ms * 4 : ms;
};
const topEvery = (c: Coin, now: number) => (now - c.bondedAt < 3600_000 ? 2 * MIN : 5 * MIN) * (rpcUsage.bytes > DAILY_BYTES_CAP ? 4 : 1);

function loadCoins() {
  const rows = db.prepare("SELECT * FROM coins WHERE state = 'live'").all() as Record<string, any>[]; // eslint-disable-line @typescript-eslint/no-explicit-any
  for (const r of rows) {
    const c: Coin = {
      mint: r.mint, pool: r.pool, quote: r.quote, bondedAt: r.bonded_at, baseIn: r.base_in, quoteIn: r.quote_in,
      baseVault: r.base_vault, quoteVault: r.quote_vault, launch: r.launch ? JSON.parse(r.launch) : null, launchBusy: false,
      poolBase: r.pool_base, poolQuote: r.pool_quote, bondMcapQ: r.bond_mcap_q, lowSince: r.low_since, lastTrade: r.last_trade,
      polledAt: r.polled_at ?? 0, topAt: r.top_at ?? 0, accounts: new Map(), owners: new Map(),
    };
    for (const a of db.prepare('SELECT account, owner, role, amount, seen FROM accounts WHERE mint = ?').all(c.mint) as unknown as Acc[]) c.accounts.set(a.account, a);
    for (const b of db.prepare(`SELECT owner, amount FROM (SELECT owner, amount, ROW_NUMBER() OVER (PARTITION BY owner ORDER BY t DESC) rn FROM balances WHERE mint = ?) WHERE rn = 1`).all(c.mint) as { owner: string; amount: number }[]) {
      if (b.amount >= 0) c.owners.set(b.owner, b.amount);
    }
    coins.set(c.mint, c);
  }
  log(`loaded ${coins.size} live coins`);
}

function addCoin(g: Graduation, now: number) {
  if (coins.has(g.mint) || kindOf(g) !== 'standard') return;
  if (db.prepare('SELECT 1 FROM coins WHERE mint = ?').get(g.mint)) return; // known (dead, waiting for the prune)
  const qDec = g.quote === WSOL ? 9 : 6;
  const p = openingPrice(g, qDec, DECIMALS);
  const c: Coin = {
    mint: g.mint, pool: g.pool, quote: g.quote, bondedAt: g.t, baseIn: g.baseIn, quoteIn: g.quoteIn,
    baseVault: null, quoteVault: null, launch: null, launchBusy: false, poolBase: null, poolQuote: null,
    bondMcapQ: p != null ? p * 1e9 : null, lowSince: null, lastTrade: null, polledAt: 0, topAt: 0, accounts: new Map(), owners: new Map(),
  };
  db.prepare(`INSERT OR IGNORE INTO coins (mint, pool, quote, bonded_at, sig, base_in, quote_in, bond_mcap_q, added_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(g.mint, g.pool, g.quote, g.t, g.sig, g.baseIn, g.quoteIn, c.bondMcapQ, now);
  coins.set(g.mint, c);
}

function saveAccount(mint: string, a: Acc) {
  db.prepare(`INSERT INTO accounts (account, mint, owner, role, amount, seen) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(account) DO UPDATE SET owner = excluded.owner, role = excluded.role, amount = excluded.amount, seen = excluded.seen`)
    .run(a.account, mint, a.owner, a.role, a.amount, a.seen === Infinity ? 9e15 : a.seen);
}
const rank = (r: Acc['role']) => ({ vault: 3, dev: 2, launch: 1, top: 0 })[r];
function track(c: Coin, account: string, owner: string | null, role: Acc['role'], now: number) {
  const a = c.accounts.get(account);
  if (a) {
    if (rank(role) > rank(a.role)) a.role = role;
    if (owner && !a.owner) a.owner = owner;
    a.seen = Math.max(a.seen, role === 'top' ? now : Infinity);
    saveAccount(c.mint, a);
    return;
  }
  const n: Acc = { account, owner, role, amount: null, seen: role === 'top' ? now : Infinity };
  c.accounts.set(account, n);
  saveAccount(c.mint, n);
}

function kill(c: Coin, why: string, now: number) {
  db.prepare("UPDATE coins SET state = 'dead', dead_at = ?, dead_why = ? WHERE mint = ?").run(now, why, c.mint);
  coins.delete(c.mint);
}

// ---- discovery --------------------------------------------------------------------------------------

const seenSigs = new Set<string>();
async function readGraduation(x: SigInfo, lane: 0 | 3) {
  if (seenSigs.has(x.signature) || x.err) return;
  seenSigs.add(x.signature);
  const tx = await getTx(x.signature, lane).catch(() => null);
  const g = tx && parseGraduation(tx, x.signature);
  if (g) addCoin(g, Date.now());
}

async function head() {
  const newest = getMeta(db, 'newest_sig');
  const sigs = await signaturesFor(PUMP_AUTHORITY, { until: newest ?? undefined, limit: 100 }, 0);
  if (!sigs.length) return;
  setMeta(db, 'newest_sig', sigs[0].signature);
  for (const x of sigs.reverse()) await readGraduation(x, 0);
}

// Walk back to BACKFILL_H hours ago (or to where the last run stopped) and read what we have not seen.
async function backfill() {
  const stopAt = getMeta(db, 'newest_sig');
  const cut = Date.now() - BACKFILL_H * 3600_000;
  for (const r of db.prepare('SELECT sig FROM coins').all() as { sig: string | null }[]) if (r.sig) seenSigs.add(r.sig);
  let before: string | undefined;
  const todo: SigInfo[] = [];
  for (let page = 0; page < 200; page++) {
    const sigs = await signaturesFor(PUMP_AUTHORITY, { before, limit: 1000 }, 3);
    let done = sigs.length < 1000;
    for (const x of sigs) {
      if (x.signature === stopAt || (x.blockTime ?? 0) * 1000 < cut) { done = true; break; }
      todo.push(x);
    }
    if (done) break;
    before = sigs[sigs.length - 1].signature;
  }
  log(`backfill: ${todo.length} signatures to read`);
  for (const x of todo) await readGraduation(x, 3);
  log('backfill done');
}

// ---- pool vaults and launch -------------------------------------------------------------------------

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58(buf: Uint8Array): string {
  let n = BigInt('0x' + (Buffer.from(buf).toString('hex') || '0'));
  let s = '';
  const Z = BigInt(0), F = BigInt(58);
  while (n > Z) { s = B58[Number(n % F)] + s; n /= F; }
  for (const b of buf) { if (b === 0) s = '1' + s; else break; }
  return s;
}
type AccInfo = { data: [string, string] } | null;
const many = (ids: string[], slice: { offset: number; length: number }, lane: 0 | 1 | 2 | 3 = 0) =>
  rpc<{ value: AccInfo[] }>('getMultipleAccounts', [ids, { encoding: 'base64', dataSlice: slice, commitment: 'confirmed' }], { lane });

// PumpSwap pool: 8 discriminator + u8 bump + u16 index + creator + base_mint + quote_mint + lp_mint = 139 → base vault, then quote vault.
const vaultTries = new Map<string, number>();
async function findVaults(list: Coin[]) {
  for (let i = 0; i < list.length; i += 100) {
    const chunk = list.slice(i, i + 100);
    const r = await many(chunk.map((c) => c.pool), { offset: 139, length: 64 });
    r.value.forEach((v, k) => {
      const c = chunk[k];
      if (!v) {
        const n = (vaultTries.get(c.mint) ?? 0) + 1;
        vaultTries.set(c.mint, n);
        if (n >= 5) kill(c, 'pool account not readable', Date.now());
        return;
      }
      const d = Buffer.from(v.data[0], 'base64');
      c.baseVault = b58(d.subarray(0, 32));
      c.quoteVault = b58(d.subarray(32, 64));
      db.prepare('UPDATE coins SET base_vault = ?, quote_vault = ? WHERE mint = ?').run(c.baseVault, c.quoteVault, c.mint);
      track(c, c.baseVault, c.pool, 'vault', Date.now());
    });
  }
}

let launchRunning = 0;
function startLaunchReads() {
  const want = [...coins.values()].filter((c) => !c.launch && !c.launchBusy && c.polledAt > 0).sort((a, b) => b.bondedAt - a.bondedAt);
  for (const c of want) {
    if (launchRunning >= 2) return;
    launchRunning++;
    c.launchBusy = true;
    readLaunch(c.mint, [c.pool])
      .then((l) => {
        c.launch = l;
        db.prepare('UPDATE coins SET launch = ? WHERE mint = ?').run(JSON.stringify(l), c.mint);
        if (l.state === 'ready' && coins.has(c.mint)) {
          const now = Date.now();
          for (const w of l.launch.wallets) for (const a of w.accounts) track(c, a, w.owner, 'launch', now);
          for (const a of l.launch.creatorAccounts) track(c, a, l.launch.creator, 'dev', now);
        }
      })
      .catch((e) => log('launch read failed', c.mint.slice(0, 8), e instanceof Error ? e.message : e))
      .finally(() => { launchRunning--; c.launchBusy = false; });
  }
}

let topRunning = false;
async function refreshTop() {
  if (topRunning) return;
  topRunning = true;
  try {
    const now = Date.now();
    const due = [...coins.values()].filter((c) => c.polledAt > 0 && now - c.topAt >= topEvery(c, now)).sort((a, b) => a.topAt - b.topAt).slice(0, 5);
    for (const c of due) {
      if (rpcQueued()[2] > 10) break;
      const r = await rpc<{ value: { address: string }[] }>('getTokenLargestAccounts', [c.mint, { commitment: 'confirmed' }], { lane: 2 }).catch(() => null);
      c.topAt = Date.now();
      db.prepare('UPDATE coins SET top_at = ? WHERE mint = ?').run(c.topAt, c.mint);
      if (!r || !coins.has(c.mint)) continue;
      for (const v of r.value.slice(0, TOP_N)) track(c, v.address, null, 'top', c.topAt);
      // Wallets out of the top 20 for a while stop being read; their last balance stays as history.
      for (const a of [...c.accounts.values()]) {
        if (a.role !== 'top' || c.topAt - a.seen < TOP_DROP_MS) continue;
        c.accounts.delete(a.account);
        db.prepare('DELETE FROM accounts WHERE account = ?').run(a.account);
        if (a.owner && ![...c.accounts.values()].some((b) => b.owner === a.owner)) {
          c.owners.delete(a.owner);
          db.prepare('INSERT INTO balances (mint, owner, t, amount) VALUES (?, ?, ?, -1)').run(c.mint, a.owner, c.topAt);
        }
      }
    }
  } finally {
    topRunning = false;
  }
}

// ---- balance reads ------------------------------------------------------------------------------------

let polling = false;
async function pollDue() {
  if (polling) return;
  polling = true;
  try {
    const now = Date.now();
    const due = [...coins.values()].filter((c) => c.baseVault && now - c.polledAt >= cadence(c, now)).sort((a, b) => a.polledAt - b.polledAt);
    if (!due.length) return;
    // Accounts whose owner we know: the 8-byte amount only. New ones: owner + amount.
    const known: [Coin, Acc][] = [];
    const fresh: [Coin, Acc][] = [];
    const vaults: [Coin, 'base' | 'quote', string][] = [];
    for (const c of due) {
      vaults.push([c, 'quote', c.quoteVault!]);
      for (const a of c.accounts.values()) (a.owner ? known : fresh).push([c, a]);
      if (known.length + fresh.length > 1500) break; // the rest next round
    }
    const amounts = new Map<string, number | null>(); // account → raw amount (null = closed)
    const owners = new Map<string, string>();
    const ids = [...new Set([...known.map(([, a]) => a.account), ...vaults.map(([, , v]) => v)])];
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      const r = await many(chunk, { offset: 64, length: 8 });
      r.value.forEach((v, k) => amounts.set(chunk[k], v ? Number(Buffer.from(v.data[0], 'base64').readBigUInt64LE(0)) : null));
    }
    const fids = fresh.map(([, a]) => a.account);
    for (let i = 0; i < fids.length; i += 100) {
      const chunk = fids.slice(i, i + 100);
      const r = await many(chunk, { offset: 32, length: 40 });
      r.value.forEach((v, k) => {
        if (!v) { amounts.set(chunk[k], null); return; }
        const d = Buffer.from(v.data[0], 'base64');
        owners.set(chunk[k], b58(d.subarray(0, 32)));
        amounts.set(chunk[k], Number(d.readBigUInt64LE(32)));
      });
    }
    const t = Date.now();
    const doneCoins = new Set([...known, ...fresh].map(([c]) => c));
    for (const c of doneCoins) if (coins.has(c.mint)) apply(c, amounts, owners, t);
  } catch (e) {
    log('poll failed', e instanceof Error ? e.message : e);
  } finally {
    polling = false;
  }
}

function apply(c: Coin, amounts: Map<string, number | null>, owners: Map<string, string>, t: number) {
  const insBal = db.prepare('INSERT INTO balances (mint, owner, t, amount) VALUES (?, ?, ?, ?)');
  const insEv = db.prepare('INSERT INTO events (mint, t, owner, tag, delta_pct, now_pct) VALUES (?, ?, ?, ?, ?, ?)');
  const supply = 1e9;
  const pp = (x: number) => (x / supply) * 100;
  const first = c.polledAt === 0;
  if (first) c.lastTrade ??= t; // the quiet clock starts at our first read
  // Pool reserves → market cap in quote units.
  const qDec = c.quote === WSOL ? 9 : 6;
  const base = c.baseVault ? amounts.get(c.baseVault) : undefined;
  const quote = c.quoteVault ? amounts.get(c.quoteVault) : undefined;
  if (base != null && quote != null && base > 0) {
    const pb = base / 10 ** DECIMALS, pq = quote / 10 ** qDec;
    if (c.poolQuote != null && pq !== c.poolQuote) c.lastTrade = t;
    c.poolBase = pb;
    c.poolQuote = pq;
  }
  const mcapQ = c.poolBase && c.poolQuote != null ? (c.poolQuote / c.poolBase) * supply : null;

  // Owner balances.
  const sum = new Map<string, number>();
  const firstRead = new Set<string>(); // wallets with an account read for the first time: a new baseline, not a move
  for (const a of c.accounts.values()) {
    if (!amounts.has(a.account)) continue;
    if (!a.owner && owners.has(a.account)) { a.owner = owners.get(a.account)!; saveAccount(c.mint, a); }
    if (!a.owner) { c.accounts.delete(a.account); db.prepare('DELETE FROM accounts WHERE account = ?').run(a.account); continue; } // closed before we knew whose
    const amt = (amounts.get(a.account) ?? 0) / 10 ** DECIMALS;
    if (a.amount == null) firstRead.add(a.owner);
    a.amount = amt;
    sum.set(a.owner, (sum.get(a.owner) ?? 0) + amt);
  }
  const skip = new Set([c.pool, ...(c.launch?.state === 'ready' && c.launch.launch.curve ? [c.launch.launch.curve] : [])]);
  const rankBefore = [...c.owners.entries()].filter(([o, b]) => !skip.has(o) && b > 0).sort((a, b) => b[1] - a[1]).map(([o]) => o);
  const launch = c.launch?.state === 'ready' ? c.launch.launch : null;
  const bundle = new Set(launch?.wallets.map((w) => w.owner) ?? []);
  const tag = (o: string) => {
    if (launch && o === launch.creator) return 'DEV';
    if (bundle.has(o)) return 'BUNDLE';
    const r = rankBefore.indexOf(o);
    return r >= 0 && r < TOP_N ? `TOP${r + 1}` : 'WALLET';
  };
  for (const [o, amt] of sum) {
    const prev = c.owners.get(o);
    if (prev === amt) continue;
    c.owners.set(o, amt);
    if (skip.has(o)) continue; // the pool: its coin side is pool_base on the coin row
    insBal.run(c.mint, o, t, amt);
    if (prev != null && !firstRead.has(o) && Math.abs(pp(amt - prev)) >= HOLDER_DEFAULTS.moveMinPct) insEv.run(c.mint, t, o, tag(o), pp(amt - prev), pp(amt));
  }
  c.polledAt = t;

  // Dead?
  let dead: string | null = null;
  if (mcapQ != null && c.bondMcapQ) {
    const low = mcapQ < DEAD_FRACTION * c.bondMcapQ;
    if (!low) c.lowSince = null;
    else if (c.lowSince == null) c.lowSince = t;
    if (low && first && t - c.bondedAt > 3600_000) dead = 'under 15% of bond market cap';
    else if (low && t - c.lowSince! >= DEAD_LOW_MS) dead = 'under 15% of bond market cap for 15 min';
  }
  if (!dead && c.lastTrade && t - c.lastTrade > DEAD_QUIET_MS) dead = 'no trade for 2 h';
  db.prepare('UPDATE coins SET pool_base = ?, pool_quote = ?, mcap_q = ?, low_since = ?, last_trade = ?, polled_at = ? WHERE mint = ?')
    .run(c.poolBase, c.poolQuote, mcapQ, c.lowSince, c.lastTrade, t, c.mint);
  if (dead) kill(c, dead, t);
}

// ---- housekeeping ----------------------------------------------------------------------------------

export function prune(now = Date.now()) {
  const dead = db.prepare("SELECT mint FROM coins WHERE state = 'dead'").all() as { mint: string }[];
  db.exec('BEGIN');
  try {
    for (const { mint } of dead) {
      for (const tbl of ['balances', 'events', 'accounts', 'coins']) db.prepare(`DELETE FROM ${tbl} WHERE mint = ?`).run(mint);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  for (const { mint } of dead) { try { unlinkSync(path.join(LAUNCH_DIR, `${mint}.json`)); } catch { /* none */ } }
  db.exec('PRAGMA incremental_vacuum;');
  setMeta(db, 'last_prune', String(now));
  log(`prune: deleted ${dead.length} dead coins and their rows`);
}

function compact(now = Date.now()) {
  const cut = now - KEEP_HISTORY_MS;
  const r = db.prepare(`DELETE FROM balances WHERE t < ? AND rowid NOT IN (
      SELECT rowid FROM (SELECT rowid, ROW_NUMBER() OVER (PARTITION BY mint, owner ORDER BY t DESC) rn FROM balances WHERE t < ?) WHERE rn = 1)`).run(cut, cut);
  if (r.changes) log(`compact: ${r.changes} old balance rows`);
}

function status() {
  const live = coins.size;
  const accts = [...coins.values()].reduce((s, c) => s + c.accounts.size, 0);
  const noLaunch = [...coins.values()].filter((c) => !c.launch).length;
  const dead = (db.prepare("SELECT COUNT(*) n FROM coins WHERE state = 'dead'").get() as { n: number }).n;
  const ev = (db.prepare('SELECT COUNT(*) n FROM events WHERE t > ?').get(Date.now() - 3600_000) as { n: number }).n;
  const st = { at: Date.now(), live, dead, accounts: accts, launchPending: noLaunch, events1h: ev, ...rpcUsage, queued: rpcQueued() };
  setMeta(db, 'status', JSON.stringify(st));
  log(`live ${live} (${accts} accounts, ${noLaunch} launch reads pending), dead ${dead}, events/1h ${ev}, calls ${rpcUsage.calls} (${rpcUsage.pollCalls} on Alchemy, ${(rpcUsage.pollCU / 1000).toFixed(0)}k CU, ${rpcUsage.pollOverflow} 429s moved there, ${rpcUsage.pollFailed} fell back), 429s ${rpcUsage.limited}, ${(rpcUsage.bytes / 1e6).toFixed(1)} MB today, queue ${rpcQueued().join('/')}`);
}

// ---- main -------------------------------------------------------------------------------------------

async function every(ms: number, fn: () => Promise<void> | void, name: string) {
  for (;;) {
    try { await fn(); } catch (e) { log(`${name} failed`, e instanceof Error ? e.message : e); }
    await new Promise((r) => setTimeout(r, ms));
  }
}

async function main() {
  if (process.argv.includes('--prune-now')) { prune(); return; }
  loadCoins();
  let stopping = false;
  process.on('SIGTERM', () => { stopping = true; log('stopping'); db.close(); process.exit(0); });
  process.on('SIGINT', () => { stopping = true; log('stopping'); db.close(); process.exit(0); });
  void every(10_000, head, 'head');
  void backfill().catch((e) => log('backfill failed', e instanceof Error ? e.message : e));
  void every(2_000, async () => { const need = [...coins.values()].filter((c) => !c.baseVault); if (need.length) await findVaults(need); }, 'vaults');
  void every(1_000, pollDue, 'poll');
  void every(5_000, startLaunchReads, 'launch');
  void every(5_000, refreshTop, 'top');
  void every(60_000, status, 'status');
  void every(COMPACT_EVERY_MS, compact, 'compact');
  void every(10 * MIN, () => {
    const last = Number(getMeta(db, 'last_prune') || 0);
    if (!last) setMeta(db, 'last_prune', String(Date.now()));
    else if (Date.now() - last >= PRUNE_EVERY_MS) prune();
  }, 'prune');
  void stopping;
}

void main();

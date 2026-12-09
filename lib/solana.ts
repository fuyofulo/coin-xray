// Solana side of the bonded list, server only. Reads pump.fun graduations straight from the chain on a free RPC node.
//
// Every graduation is a pump.fun `migrate` that calls PumpSwap `create_pool` for the coin. Those transactions all touch
// pump.fun's withdraw authority (39azUY…), so listing that account's signatures and reading each transaction finds them.
// Public nodes allow ~40 getTransaction calls per 10 s per IP, so calls go out one at a time with a gap.

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';

export const PUMP_AUTHORITY = '39azUYFWPz3VHgKCf3VChUwbpURdCHRxjWVowf5jUJjg';
export const PUMPSWAP = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';
export const WSOL = 'So11111111111111111111111111111111111111112';
export const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const CREATE_POOL = [233, 146, 209, 142, 207, 104, 64, 188];

const RPC_URL = () => process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const GAP_MS = () => parseInt(process.env.SOLANA_RPC_GAP_MS || '330', 10);

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function base58Decode(s: string): Uint8Array {
  const bytes: number[] = [];
  for (const c of s) {
    let carry = B58.indexOf(c);
    if (carry < 0) throw new Error('not base58');
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 255;
      carry >>= 8;
    }
    while (carry) {
      bytes.push(carry & 255);
      carry >>= 8;
    }
  }
  for (const c of s) {
    if (c === '1') bytes.push(0);
    else break;
  }
  return Uint8Array.from(bytes.reverse());
}

const u64 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getBigUint64(at, true);

export interface Graduation {
  mint: string; // the coin
  quote: string; // what it is paired with (wSOL for most)
  pool: string; // the PumpSwap pool
  sig: string;
  t: number; // block time, ms
  baseIn: string; // raw amounts deposited into the new pool (strings: bigint-safe JSON)
  quoteIn: string;
}

interface Ix { programId?: string; accounts?: string[]; data?: string }
interface Tx {
  blockTime?: number | null;
  meta?: { err?: unknown; innerInstructions?: { instructions: Ix[] }[] | null } | null;
  transaction?: { signatures?: string[]; message?: { instructions?: Ix[] } };
}

// Find PumpSwap create_pool in a jsonParsed transaction (outer or inner). Accounts: 0 pool, 3 base mint, 4 quote mint.
// Args after the 8-byte discriminator: u16 index, u64 base_amount_in, u64 quote_amount_in.
export function parseGraduation(tx: Tx, sig?: string): Graduation | null {
  if (!tx || tx.meta?.err) return null;
  const all: Ix[] = [...(tx.transaction?.message?.instructions ?? []), ...(tx.meta?.innerInstructions ?? []).flatMap((x) => x.instructions)];
  for (const ix of all) {
    if (ix.programId !== PUMPSWAP || !ix.data || !ix.accounts || ix.accounts.length < 5) continue;
    let d: Uint8Array;
    try { d = base58Decode(ix.data); } catch { continue; }
    if (d.length < 26 || CREATE_POOL.some((v, i) => d[i] !== v)) continue;
    return {
      mint: ix.accounts[3],
      quote: ix.accounts[4],
      pool: ix.accounts[0],
      sig: sig ?? tx.transaction?.signatures?.[0] ?? '',
      t: (tx.blockTime ?? 0) * 1000,
      baseIn: u64(d, 10).toString(),
      quoteIn: u64(d, 18).toString(),
    };
  }
  return null;
}

// Opening price of the pool in quote units per token, from the deposited amounts. pump.fun coins have 6 decimals.
export function openingPrice(g: Graduation, quoteDecimals: number, baseDecimals = 6): number | null {
  const b = Number(g.baseIn) / 10 ** baseDecimals;
  const q = Number(g.quoteIn) / 10 ** quoteDecimals;
  return b > 0 ? q / b : null;
}

// Second node (Alchemy). Off unless SOLANA_POLL_URL is set, or SOLANA_USE_ALCHEMY=1 and the key file exists
// (ALCHEMY_KEY_FILE, default ~/code/copy-trading/secrets/alchemy.key: a bare key or the full https URL). Only the
// indexer turns it on, so one process owns the daily budget.
export function alchemyUrl(raw: string): string {
  const t = raw.trim();
  if (!t) return '';
  return t.startsWith('https://') ? t : `https://solana-mainnet.g.alchemy.com/v2/${t}`;
}
let pollUrl: string | null = null;
function pollUrlNow(): string {
  if (pollUrl !== null) return pollUrl;
  pollUrl = process.env.SOLANA_POLL_URL || '';
  if (!pollUrl && process.env.SOLANA_USE_ALCHEMY === '1') {
    const file = process.env.ALCHEMY_KEY_FILE || `${homedir()}/code/copy-trading/secrets/alchemy.key`;
    try { pollUrl = alchemyUrl(readFileSync(file, 'utf8')); } catch { pollUrl = ''; }
  }
  return pollUrl;
}

// Alchemy's published compute units per call (docs: compute-unit-costs, Solana table). Free plan: 30M a month.
// The daily cap (SOLANA_POLL_DAILY_CU, default 900k, about 28M a month) counts every attempt, 429s included, so the
// real bill is at or under it. Once spent, the second node is skipped until the next UTC day.
export const CU: Record<string, number> = {
  getMultipleAccounts: 20, getTokenLargestAccounts: 20, getTransaction: 40, getSignaturesForAddress: 40,
  getAccountInfo: 10, getTokenAccountsByOwner: 10,
};
export const cuOf = (method: string) => CU[method] ?? 40;
const POLL_DAILY_CU = () => parseInt(process.env.SOLANA_POLL_DAILY_CU || '900000', 10);

// --- paced JSON-RPC ---
// One call at a time per node, with a gap. Lanes (lower goes first): 0 = a coin page someone has open (or the
// indexer's discovery head), 1 = a one-time launch read, 2 = default (top-holder refresh, bonded list), 3 = backfill.
// A second node takes every getMultipleAccounts (the balance reads) so the main node keeps its budget for signatures
// and transactions, and takes one retry of any call the main node answers with 429 instead of waiting it out. If the
// second node fails or its daily budget is spent, the call stays on the main node.
export type Lane = 0 | 1 | 2 | 3;
interface RpcNode { url: () => string; gap: () => number; lanes: (() => Promise<void>)[][]; pumping: boolean; last: number }
const mkNode = (url: () => string, gap: () => number): RpcNode => ({ url, gap, lanes: [[], [], [], []], pumping: false, last: 0 });
const MAIN = mkNode(RPC_URL, GAP_MS);
const POLL = mkNode(pollUrlNow, () => parseInt(process.env.SOLANA_POLL_GAP_MS || '250', 10));
export const rpcUsage = { day: '', calls: 0, limited: 0, bytes: 0, pollCalls: 0, pollFailed: 0, pollCU: 0, pollOverflow: 0 };
const fresh = () => ({ calls: 0, limited: 0, bytes: 0, pollCalls: 0, pollFailed: 0, pollCU: 0, pollOverflow: 0 });
function rollDay() {
  const day = new Date().toISOString().slice(0, 10);
  if (rpcUsage.day !== day) Object.assign(rpcUsage, { day, ...fresh() });
}
// Can the second node take this call within today's budget?
export function pollOk(method: string): boolean {
  if (!POLL.url()) return false;
  rollDay();
  return rpcUsage.pollCU + cuOf(method) <= POLL_DAILY_CU();
}

async function pump(n: RpcNode) {
  if (n.pumping) return;
  n.pumping = true;
  const next = () => n.lanes[0].shift() ?? n.lanes[1].shift() ?? n.lanes[2].shift() ?? n.lanes[3].shift();
  try {
    for (let job = next(); job; job = next()) await job();
  } finally {
    n.pumping = false;
  }
}

async function call<T>(n: RpcNode, method: string, params: unknown[]): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const wait = n.last + n.gap() - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    n.last = Date.now();
    rollDay();
    rpcUsage.calls++;
    if (n === POLL) {
      rpcUsage.pollCalls++;
      rpcUsage.pollCU += cuOf(method);
    }
    const res = await fetch(n.url(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text().catch(() => '');
    rpcUsage.bytes += text.length; // body size before gzip: an upper bound on the internet used
    let j: { result?: T; error?: { code: number; message: string } } | null = null;
    try { j = JSON.parse(text); } catch { /* not JSON */ }
    const limited = res.status === 429 || j?.error?.code === 429 || j?.error?.code === -32005;
    if (limited) rpcUsage.limited++;
    if (limited && n === MAIN && pollOk(method)) {
      rpcUsage.pollOverflow++;
      try {
        return await enqueue(POLL, 0, () => call<T>(POLL, method, params));
      } catch {
        rpcUsage.pollFailed++; // fall through to waiting it out on the main node
      }
    }
    if (limited && attempt < 4) {
      await new Promise((r) => setTimeout(r, 1500 * 2 ** attempt));
      continue;
    }
    if (!res.ok || !j || j.error) throw new Error(`${method}: ${j?.error?.message ?? res.status}`);
    return j.result as T;
  }
}

function enqueue<T>(n: RpcNode, lane: Lane, run: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    n.lanes[lane].push(() => run().then(resolve, reject));
    void pump(n);
  });
}

export function rpc<T>(method: string, params: unknown[], opts: { lane?: Lane } = {}): Promise<T> {
  const lane = opts.lane ?? 2;
  if (method === 'getMultipleAccounts' && pollOk(method)) {
    return enqueue(POLL, lane, () => call<T>(POLL, method, params)).catch(() => {
      rpcUsage.pollFailed++;
      return enqueue(MAIN, lane, () => call<T>(MAIN, method, params));
    });
  }
  return enqueue(MAIN, lane, () => call<T>(MAIN, method, params));
}

// Calls waiting per lane on the main node: lets a caller hold back low-priority work.
export const rpcQueued = () => MAIN.lanes.map((l) => l.length);

export interface SigInfo { signature: string; blockTime: number | null; err: unknown }

export const signaturesFor = (address: string, opts: { before?: string; until?: string; limit?: number }, lane: Lane = 2) =>
  rpc<SigInfo[]>('getSignaturesForAddress', [address, { limit: 100, ...opts }], { lane });

export const getTx = (sig: string, lane: Lane = 2) =>
  rpc<Tx | null>('getTransaction', [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 }], { lane });

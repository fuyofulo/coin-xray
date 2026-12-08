// Solana side of the bonded list, server only. Reads pump.fun graduations straight from the chain on a free RPC node.
//
// Every graduation is a pump.fun `migrate` that calls PumpSwap `create_pool` for the coin. Those transactions all touch
// pump.fun's withdraw authority (39azUY…), so listing that account's signatures and reading each transaction finds them.
// Public nodes allow ~40 getTransaction calls per 10 s per IP, so calls go out one at a time with a gap.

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

// --- paced JSON-RPC ---
// One call at a time with a gap. Lanes: 0 = a coin page someone has open, 1 = its one-time launch read, 2 = bonded backfill.
const lanes: (() => Promise<void>)[][] = [[], [], []];
let pumping = false;
let last = 0;
export const rpcUsage = { day: '', calls: 0, limited: 0 };

async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    for (let job = lanes[0].shift() ?? lanes[1].shift() ?? lanes[2].shift(); job; job = lanes[0].shift() ?? lanes[1].shift() ?? lanes[2].shift()) await job();
  } finally {
    pumping = false;
  }
}

export function rpc<T>(method: string, params: unknown[], opts: { lane?: 0 | 1 | 2 } = {}): Promise<T> {
  const run = async (): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      const wait = last + GAP_MS() - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      last = Date.now();
      const day = new Date().toISOString().slice(0, 10);
      if (rpcUsage.day !== day) Object.assign(rpcUsage, { day, calls: 0, limited: 0 });
      rpcUsage.calls++;
      const res = await fetch(RPC_URL(), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        cache: 'no-store',
      });
      const j = (await res.json().catch(() => null)) as { result?: T; error?: { code: number; message: string } } | null;
      const limited = res.status === 429 || j?.error?.code === 429;
      if (limited && attempt < 4) {
        rpcUsage.limited++;
        await new Promise((r) => setTimeout(r, 1500 * 2 ** attempt));
        continue;
      }
      if (!res.ok || !j || j.error) throw new Error(`${method}: ${j?.error?.message ?? res.status}`);
      return j.result as T;
    }
  };
  return new Promise<T>((resolve, reject) => {
    lanes[opts.lane ?? 2].push(() => run().then(resolve, reject));
    void pump();
  });
}

export interface SigInfo { signature: string; blockTime: number | null; err: unknown }

export const signaturesFor = (address: string, opts: { before?: string; until?: string; limit?: number }) =>
  rpc<SigInfo[]>('getSignaturesForAddress', [address, { limit: 100, ...opts }]);

export const getTx = (sig: string) => rpc<Tx | null>('getTransaction', [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 }]);

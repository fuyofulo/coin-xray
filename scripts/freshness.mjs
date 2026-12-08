// How fresh are pool trades on this key? Polls N times and prints the age of the newest trade.
// Usage: node scripts/freshness.mjs <pool> [times=6] [gapSeconds=15]
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';

const pool = process.argv[2];
const times = +(process.argv[3] || 6);
const gap = +(process.argv[4] || 15);
const key = (process.env.COINGECKO_API_KEY || readFileSync(process.env.COINGECKO_KEY_FILE || `${homedir()}/code/copy-trading/secrets/coingecko.key`, 'utf8')).trim();
const demo = key.startsWith('CG-') && process.env.PRO !== '1';
const base = demo ? 'https://api.coingecko.com/api/v3' : 'https://pro-api.coingecko.com/api/v3';
const hdr = { [demo ? 'x-cg-demo-api-key' : 'x-cg-pro-api-key']: key };

let prevNewest = null;
for (let i = 0; i < times; i++) {
  const t0 = Date.now();
  const r = await fetch(`${base}/onchain/networks/solana/pools/${pool}/trades`, { headers: hdr });
  const j = await r.json();
  const ts = (j.data ?? []).map((d) => Date.parse(d.attributes.block_timestamp)).sort((a, b) => b - a);
  const newest = ts[0];
  const cacheHdr = r.headers.get('cache-control') || '-';
  console.log(
    `${new Date(t0).toISOString().slice(11, 19)} status ${r.status} trades ${ts.length} newest ${new Date(newest).toISOString().slice(11, 19)} age ${((t0 - newest) / 1000).toFixed(0)}s ` +
      `span ${((ts[0] - ts[ts.length - 1]) / 1000).toFixed(0)}s changed ${prevNewest == null ? '-' : newest !== prevNewest} cache-control ${cacheHdr}`,
  );
  prevNewest = newest;
  if (i < times - 1) await new Promise((res) => setTimeout(res, gap * 1000));
}

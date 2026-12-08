// Dev helper: GET a CoinGecko Pro path with the key from a file, print the JSON.
// Usage: node scripts/cg.mjs "/onchain/networks/solana/new_pools?page=1" [maxChars]
// The key is read from $COINGECKO_KEY_FILE (default ~/code/copy-trading/secrets/coingecko.key) and never printed.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';

const keyFile = process.env.COINGECKO_KEY_FILE || `${homedir()}/code/copy-trading/secrets/coingecko.key`;
const key = readFileSync(keyFile, 'utf8').trim();
const path = process.argv[2];
const max = parseInt(process.argv[3] || '4000', 10);
const demo = key.startsWith('CG-') && process.env.PRO !== '1';
const url = `https://${demo ? 'api' : 'pro-api'}.coingecko.com/api/v3${path}`;
const t0 = Date.now();
const res = await fetch(url, { headers: { [demo ? 'x-cg-demo-api-key' : 'x-cg-pro-api-key']: key, accept: 'application/json' } });
const text = await res.text();
console.log(`HTTP ${res.status} in ${Date.now() - t0} ms, ${text.length} bytes`);
const out = process.env.RAW ? text : (() => { try { return JSON.stringify(JSON.parse(text), null, 1); } catch { return text; } })();
console.log(out.split(key).join('[key]').slice(0, max));

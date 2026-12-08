// Dev probe: PumpSwap pools ranked by 24h activity. How many pages, how many pump.fun graduates, how old.
// Usage: node scripts/pumpswap.mjs [pages=10] [sort=h24_tx_count_desc]
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';

const key = readFileSync(process.env.COINGECKO_KEY_FILE || `${homedir()}/code/copy-trading/secrets/coingecko.key`, 'utf8').trim();
const demo = key.startsWith('CG-') && process.env.PRO !== '1';
const base = `https://${demo ? 'api' : 'pro-api'}.coingecko.com/api/v3`;
const hdr = { [demo ? 'x-cg-demo-api-key' : 'x-cg-pro-api-key']: key };
const pages = +(process.argv[2] || 10);
const sort = process.argv[3] || 'h24_tx_count_desc';

const all = new Map();
for (let p = 1; p <= pages; p++) {
  const r = await fetch(`${base}/onchain/networks/solana/dexes/pumpswap/pools?sort=${sort}&page=${p}`, { headers: hdr });
  const j = await r.json();
  const rows = j.data ?? [];
  let pump = 0;
  for (const d of rows) {
    const mint = d.relationships.base_token.data.id.replace('solana_', '');
    if (mint.endsWith('pump')) pump++;
    all.set(d.attributes.address, d);
  }
  console.log(`page ${p}: HTTP ${r.status} rows ${rows.length} pump-mints ${pump}${j.status ? ' ' + JSON.stringify(j.status) : ''}`);
  if (!rows.length) break;
}
const rows = [...all.values()];
const hrs = (t) => (Date.now() - Date.parse(t)) / 3600e3;
const ages = rows.map((d) => hrs(d.attributes.pool_created_at)).sort((a, b) => a - b);
const q = (f) => ages[Math.floor(f * (ages.length - 1))]?.toFixed(1);
console.log(`unique pools ${rows.length}; pool age hours p10 ${q(0.1)} p50 ${q(0.5)} p90 ${q(0.9)}; younger than 24h: ${ages.filter((a) => a < 24).length}`);
const last = rows[rows.length - 1]?.attributes;
console.log(`last row: ${last?.name} tx24h ${JSON.stringify(last?.transactions?.h24)} vol24h ${last?.volume_usd?.h24} mcap ${last?.market_cap_usd} fdv ${last?.fdv_usd}`);
console.log('keys:', Object.keys(rows[0]?.attributes ?? {}).join(','));

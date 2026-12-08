// Dev probe: what does /onchain/networks/solana/new_pools contain? Tally dexes and time span per page.
// Usage: node scripts/newpools.mjs [pages=3]
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';

const key = readFileSync(process.env.COINGECKO_KEY_FILE || `${homedir()}/code/copy-trading/secrets/coingecko.key`, 'utf8').trim();
const demo = key.startsWith('CG-') && process.env.PRO !== '1';
const base = `https://${demo ? 'api' : 'pro-api'}.coingecko.com/api/v3`;
const hdr = { [demo ? 'x-cg-demo-api-key' : 'x-cg-pro-api-key']: key };
const pages = +(process.argv[2] || 3);
const path = process.argv[3] || '/onchain/networks/solana/new_pools';

for (let p = 1; p <= pages; p++) {
  const r = await fetch(`${base}${path}${path.includes('?') ? '&' : '?'}page=${p}`, { headers: hdr });
  const j = await r.json();
  const rows = j.data ?? [];
  const dex = {};
  for (const d of rows) dex[d.relationships?.dex?.data?.id] = (dex[d.relationships?.dex?.data?.id] || 0) + 1;
  const ts = rows.map((d) => Date.parse(d.attributes.pool_created_at)).sort((a, b) => a - b);
  const age = (t) => ((Date.now() - t) / 60000).toFixed(1) + 'm';
  console.log(`page ${p}: HTTP ${r.status} rows ${rows.length} newest ${age(ts[ts.length - 1])} oldest ${age(ts[0])} dex ${JSON.stringify(dex)}`);
  for (const d of rows.filter((d) => d.relationships?.dex?.data?.id === 'pumpswap').slice(0, 3)) {
    const a = d.attributes;
    console.log(`   ${a.name} | ${a.address} | base ${d.relationships.base_token.data.id} | fdv ${a.fdv_usd} | mcap ${a.market_cap_usd} | created ${a.pool_created_at}`);
  }
}

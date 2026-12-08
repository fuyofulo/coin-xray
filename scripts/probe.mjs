// Step 0 probe: which CoinGecko endpoints the X-ray needs work with this key, on a real pump.fun graduate.
// Usage: node scripts/probe.mjs [coinAddress]
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';

const key = readFileSync(process.env.COINGECKO_KEY_FILE || `${homedir()}/code/copy-trading/secrets/coingecko.key`, 'utf8').trim();
const demo = key.startsWith('CG-') && process.env.PRO !== '1';
const base = `https://${demo ? 'api' : 'pro-api'}.coingecko.com/api/v3`;
const hdr = { [demo ? 'x-cg-demo-api-key' : 'x-cg-pro-api-key']: key, accept: 'application/json' };
let calls = 0;
async function get(path) {
  calls++;
  const r = await fetch(base + path, { headers: hdr });
  const text = await r.text();
  let body = null;
  try { body = JSON.parse(text); } catch {}
  const err = r.ok ? '' : (body?.status?.error_message || body?.error || text).toString().slice(0, 140);
  return { status: r.status, body, err };
}
const line = (name, r, extra = '') => console.log(`${String(r.status).padEnd(4)} ${name.padEnd(22)} ${r.err || extra}`);

console.log(`plan: ${demo ? 'DEMO (api.coingecko.com)' : 'PRO'}`);

let coin = process.argv[2];
let pool;
if (!coin) {
  const r = await get('/onchain/networks/solana/dexes/pumpswap/pools?sort=h24_tx_count_desc&include=base_token');
  line('pumpswap pools', r, `${r.body?.data?.length ?? 0} pools`);
  const today = Date.now() - 6 * 3600e3;
  const fresh = (r.body?.data ?? []).filter((p) => Date.parse(p.attributes.pool_created_at) > today && p.relationships?.base_token?.data?.id?.endsWith('pump'));
  const pick = fresh[0] ?? r.body?.data?.[0];
  if (!pick) process.exit(1);
  pool = pick.attributes.address;
  coin = pick.relationships.base_token.data.id.replace('solana_', '');
  console.log(`coin ${coin}  pool ${pool}  ${pick.attributes.name}  created ${pick.attributes.pool_created_at}  fdv $${Math.round(pick.attributes.fdv_usd)}`);
}

const info = await get(`/onchain/networks/solana/tokens/${coin}/info`);
const ia = info.body?.data?.attributes ?? {};
line('token info', info, `dev=${ia.developer_address ?? 'null'} devHold=${ia.developer_holding_percentage ?? '-'} holders=${ia.holders?.count ?? '-'} launchpad=${JSON.stringify(ia.launchpad_details ?? null)}`);

const tok = await get(`/onchain/networks/solana/tokens/${coin}?include=top_pools`);
const ta = tok.body?.data?.attributes ?? {};
const pools = (tok.body?.included ?? []).map((p) => `${p.attributes.address.slice(0, 6)} bal=${Math.round(p.attributes.base_token_balance ?? -1)}`);
line('token data', tok, `supply=${ta.normalized_total_supply} pools=[${pools.join(', ')}]`);
pool = pool || tok.body?.data?.relationships?.top_pools?.data?.[0]?.id?.replace('solana_', '');

const th = await get(`/onchain/networks/solana/tokens/${coin}/top_holders?holders=40`);
const hs = th.body?.data?.attributes?.holders ?? [];
line('top holders', th, `${hs.length} rows, updated ${th.body?.data?.attributes?.last_updated_at}; top3 ${hs.slice(0, 3).map((h) => `${h.address.slice(0, 6)} ${h.percentage}% ${h.label ?? ''}`).join(' | ')}`);

const hc = await get(`/onchain/networks/solana/tokens/${coin}/holders_chart?days=7`);
line('holders chart', hc, JSON.stringify(hc.body?.data?.attributes ?? hc.body)?.slice(0, 160));

const now = Math.floor(Date.now() / 1000);
const tr = await get(`/onchain/networks/solana/tokens/${coin}/trades/range?from=${now - 86400 * 2}&to=${now}&per_page=300`);
const td = tr.body?.data ?? [];
const pools2 = new Set(td.map((t) => t.attributes.pool_dex));
line('token trades range', tr, `${td.length} trades, dexes ${[...pools2].join(',')}, oldest ${td.at(-1)?.attributes?.block_timestamp}, cursor ${!!tr.body?.meta?.next_cursor}`);

const tt = await get(`/onchain/networks/solana/tokens/${coin}/trades`);
const ttd = tt.body?.data ?? [];
line('token trades (24h)', tt, `${ttd.length} trades, dexes ${[...new Set(ttd.map((t) => t.attributes.pool_dex))].join(',')}, oldest ${ttd.at(-1)?.attributes?.block_timestamp}`);

const pt = await get(`/onchain/networks/solana/pools/${pool}/trades`);
const ptd = pt.body?.data ?? [];
line('pool trades (24h)', pt, `${ptd.length} trades, oldest ${ptd.at(-1)?.attributes?.block_timestamp}; sample kind=${ptd[0]?.attributes?.kind} from=${ptd[0]?.attributes?.from_token_address?.slice(0, 6)} to=${ptd[0]?.attributes?.to_token_address?.slice(0, 6)} wallet=${ptd[0]?.attributes?.tx_from_address?.slice(0, 6)}`);

const oh = await get(`/onchain/networks/solana/pools/${pool}/ohlcv/minute?aggregate=1&limit=300`);
line('ohlcv minute', oh, `${oh.body?.data?.attributes?.ohlcv_list?.length ?? 0} candles`);

const wt = ptd[0] ? await get(`/onchain/networks/solana/wallets/${ptd[0].attributes.tx_from_address}/trades`) : { status: '-', err: 'no wallet' };
line('wallet trades', wt, `${wt.body?.data?.length ?? 0} trades`);

console.log(`calls: ${calls}`);

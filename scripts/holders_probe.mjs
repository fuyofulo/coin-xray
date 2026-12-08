// Dev probe: can free Solana RPC + CoinGecko give top holders now, the bonding curve, and the launch (first 10 s) buyers?
// Usage: node scripts/holders_probe.mjs <mint>
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';

const RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const mint = process.argv[2];
const key = readFileSync(process.env.COINGECKO_KEY_FILE || `${homedir()}/code/copy-trading/secrets/coingecko.key`, 'utf8').trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let calls = 0;
async function rpc(method, params) {
  for (let a = 0; ; a++) {
    calls++;
    await sleep(330);
    const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    if (r.status === 429 && a < 4) { await sleep(1500 * 2 ** a); continue; }
    const j = await r.json();
    if (j.error) throw new Error(`${method}: ${JSON.stringify(j.error)}`);
    return j.result;
  }
}
const cg = async (p) => (await fetch(`https://api.coingecko.com/api/v3${p}`, { headers: { 'x-cg-demo-api-key': key } })).json();

const t0 = Date.now();
const mintAcc = await rpc('getAccountInfo', [mint, { encoding: 'jsonParsed' }]);
const prog = mintAcc.value.owner;
const supply = Number(mintAcc.value.data.parsed.info.supply) / 10 ** mintAcc.value.data.parsed.info.decimals;
console.log('token program', prog, 'supply', supply);

const largest = await rpc('getTokenLargestAccounts', [mint, { commitment: 'confirmed' }]);
const accs = largest.value.map((v) => v.address);
const parsed = await rpc('getMultipleAccounts', [accs, { encoding: 'jsonParsed' }]);
console.log('top token accounts:', accs.length, `(${Date.now() - t0} ms)`);
largest.value.forEach((v, i) => console.log(' ', i + 1, parsed.value[i]?.data?.parsed?.info?.owner, (v.uiAmount / supply * 100).toFixed(2) + '%'));

const pools = await cg(`/onchain/networks/solana/tokens/${mint}/pools`);
for (const p of pools.data ?? []) console.log('pool', p.relationships?.dex?.data?.id, p.attributes.address, p.attributes.pool_created_at);
const curve = (pools.data ?? []).find((p) => p.relationships?.dex?.data?.id === 'pump-fun')?.attributes.address;
if (!curve) { console.log('no pump-fun pool on CoinGecko'); process.exit(0); }

// Walk the curve's signatures back to the first one.
let before, all = [];
for (let page = 0; page < 60; page++) {
  const sigs = await rpc('getSignaturesForAddress', [curve, { limit: 1000, before }]);
  all.push(...sigs);
  if (sigs.length < 1000) break;
  before = sigs.at(-1).signature;
}
const oldest = all.at(-1);
const first10 = all.filter((s) => s.blockTime != null && s.blockTime - oldest.blockTime <= 10 && !s.err);
console.log('curve sigs', all.length, 'oldest', new Date(oldest.blockTime * 1000).toISOString(), 'in first 10 s:', first10.length, `(${Date.now() - t0} ms, ${calls} calls)`);
const tx = await rpc('getTransaction', [oldest.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }]);
console.log('creator (fee payer of first tx):', tx.transaction.message.accountKeys[0].pubkey);
const bal = (tx.meta.postTokenBalances ?? []).filter((b) => b.mint === mint).map((b) => `${b.owner.slice(0, 6)} ${(b.uiTokenAmount.uiAmount / supply * 100).toFixed(2)}%`);
console.log('first tx token balances:', bal.join(', '));
console.log('total', calls, 'calls', Date.now() - t0, 'ms');

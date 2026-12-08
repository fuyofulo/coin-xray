// Probe: cost of reading token balances only (getMultipleAccounts, base64, dataSlice = the 8-byte amount at offset 64)
// for ~100 token accounts of recently graduated coins, against a full jsonParsed read. Also tries a JSON-RPC batch.
//
//   node scripts/balance_probe.mjs
import { readFileSync } from 'node:fs';

const URL = 'https://api.mainnet-beta.solana.com';
let wire = 0;
async function call(body, gzip = true) {
  const r = await fetch(URL, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(gzip ? {} : { 'Accept-Encoding': 'identity' }) }, body: JSON.stringify(body) });
  const text = await r.text();
  const len = Number(r.headers.get('content-length') || 0);
  wire += len;
  return { status: r.status, enc: r.headers.get('content-encoding'), len, text };
}
const one = (method, params) => call({ jsonrpc: '2.0', id: 1, method, params }).then((r) => JSON.parse(r.text).result);

const s = JSON.parse(readFileSync('.data/bonded.json', 'utf8'));
const mints = [];
const accts = [];
for (const m of mints) {
  const r = await one('getTokenLargestAccounts', [m]);
  accts.push(...(r?.value ?? []).map((x) => x.address));
  await new Promise((ok) => setTimeout(ok, 400));
}
for (const f of ["4qwzX8E634aaevRUiCcsGwLZsAFVQ4Ps67nZufeepump", "ZYq1ZfVmXN27fcUD2bprFG5DTLcfYVQUnDBUToGpump"]) { const L = JSON.parse(readFileSync(`.data/launch/${f}.json`, "utf8")); const l = L.launch ?? L; accts.push(...l.creatorAccounts, ...l.wallets.flatMap((w) => w.accounts)); }
const ids = accts.slice(0, 100);
console.log(`${ids.length} token accounts from ${mints.length} coins`);

for (const [label, cfg, gz] of [
  ['jsonParsed', { encoding: 'jsonParsed' }, true],
  ['amount only, gzip', { encoding: 'base64', dataSlice: { offset: 64, length: 8 } }, true],
  ['amount only, plain', { encoding: 'base64', dataSlice: { offset: 64, length: 8 } }, false],
]) {
  const t0 = Date.now();
  const r = await call({ jsonrpc: '2.0', id: 1, method: 'getMultipleAccounts', params: [ids, cfg] }, gz);
  const j = JSON.parse(r.text);
  const v = j.result?.value ?? [];
  const sample = v.find(Boolean);
  const amt = sample && cfg.encoding === 'base64' ? Buffer.from(sample.data[0], 'base64').readBigUInt64LE(0).toString() : '';
  console.log(`${label}: HTTP ${r.status} ${r.enc ?? 'plain'} wire ${r.len || '?'} B, body ${r.text.length} B, ${v.filter(Boolean).length} accounts, ${Date.now() - t0} ms ${amt && 'first amount ' + amt}`);
  await new Promise((ok) => setTimeout(ok, 400));
}
const batch = [0, 1, 2].map((i) => ({ jsonrpc: '2.0', id: i, method: 'getMultipleAccounts', params: [ids.slice(i * 33, i * 33 + 33), { encoding: 'base64', dataSlice: { offset: 64, length: 8 } }] }));
const b = await call(batch);
let n = -1;
try { n = JSON.parse(b.text).filter((x) => x.result).length; } catch {}
console.log(`batch of 3: HTTP ${b.status}, ${n} results`);
console.log(`total wire ${(wire / 1e3).toFixed(1)} KB`);

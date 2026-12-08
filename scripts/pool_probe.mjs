// Probe: read a PumpSwap pool account and check the vault addresses at offset 139 (base) and 171 (quote):
// 8 discriminator + u8 bump + u16 index + creator + base_mint + quote_mint + lp_mint = 139.
//   node scripts/pool_probe.mjs
import { readFileSync } from 'node:fs';

const URL = 'https://api.mainnet-beta.solana.com';
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const b58 = (buf) => { let n = BigInt('0x' + Buffer.from(buf).toString('hex')); let s = ''; while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; } for (const b of buf) { if (b === 0) s = '1' + s; else break; } return s; };
const call = async (method, params) => (await (await fetch(URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json()).result;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const s = JSON.parse(readFileSync('.data/bonded.json', 'utf8'));
for (const g of Object.values(s.grads).sort((a, b) => b.t - a.t).slice(0, 3)) {
  const a = await call('getAccountInfo', [g.pool, { encoding: 'base64', dataSlice: { offset: 43, length: 128 } }]);
  const d = Buffer.from(a.value.data[0], 'base64');
  const baseMint = b58(d.subarray(0, 32)), quoteMint = b58(d.subarray(32, 64)), baseVault = b58(d.subarray(96, 128));
  await sleep(400);
  const b = await call('getAccountInfo', [g.pool, { encoding: 'base64', dataSlice: { offset: 171, length: 32 } }]);
  const quoteVault = b58(Buffer.from(b.value.data[0], 'base64'));
  await sleep(400);
  const v = await call('getMultipleAccounts', [[baseVault, quoteVault], { encoding: 'jsonParsed' }]);
  const [bi, qi] = v.value.map((x) => x?.data?.parsed?.info);
  console.log(`${g.mint.slice(0, 6)} base mint ok ${baseMint === g.mint}, quote mint ok ${quoteMint === g.quote}; ` +
    `base vault owner=pool ${bi?.owner === g.pool} mint ${bi?.mint === g.mint} amt ${bi?.tokenAmount?.uiAmount}; ` +
    `quote vault owner=pool ${qi?.owner === g.pool} mint ${qi?.mint === g.quote} amt ${qi?.tokenAmount?.uiAmount}`);
  await sleep(400);
}

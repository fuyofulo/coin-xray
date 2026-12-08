// Dev probe: pump.fun graduations from a free Solana node.
// Every graduation sends a PumpSwap create_pool from pump.fun's migrate, which touches pump.fun's withdraw authority.
// Usage: node scripts/graduations.mjs [sigLimit=1000] [parseN=40] [rpc]
const AUTH = '39azUYFWPz3VHgKCf3VChUwbpURdCHRxjWVowf5jUJjg';
const PUMPSWAP = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';
const CREATE_POOL = [233, 146, 209, 142, 207, 104, 64, 188];
const sigLimit = +(process.argv[2] || 1000);
const parseN = +(process.argv[3] || 40);
const rpcUrl = process.argv[4] || 'https://api.mainnet-beta.solana.com';

const A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58head(s, n) {
  let bytes = [0];
  for (const c of s) {
    let carry = A.indexOf(c);
    for (let i = 0; i < bytes.length; i++) { carry += bytes[i] * 58; bytes[i] = carry & 255; carry >>= 8; }
    while (carry) { bytes.push(carry & 255); carry >>= 8; }
  }
  for (const c of s) { if (c === '1') bytes.push(0); else break; }
  return bytes.reverse().slice(0, n);
}

async function rpc(method, params) {
  const r = await fetch(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(`${method}: ${JSON.stringify(j.error)}`);
  return j.result;
}

const sigs = await rpc('getSignaturesForAddress', [AUTH, { limit: sigLimit }]);
const ok = sigs.filter((s) => !s.err);
const spanH = (sigs[0].blockTime - sigs[sigs.length - 1].blockTime) / 3600;
console.log(`${sigs.length} sigs (${ok.length} ok) over ${spanH.toFixed(2)} h = ${(ok.length / spanH).toFixed(0)} ok tx/h`);

let grads = 0;
const seen = new Set();
for (const s of ok.slice(0, parseN)) {
  const tx = await rpc('getTransaction', [s.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 }]);
  const all = [...(tx.transaction.message.instructions ?? []), ...(tx.meta.innerInstructions ?? []).flatMap((x) => x.instructions)];
  const cp = all.find((ix) => ix.programId === PUMPSWAP && ix.data && b58head(ix.data, 8).join() === CREATE_POOL.join());
  if (cp) {
    grads++;
    const [pool, , , base, quote] = cp.accounts;
    console.log(`${new Date(s.blockTime * 1000).toISOString().slice(11, 19)} GRAD base ${base} quote ${quote.slice(0, 6)} pool ${pool}${seen.has(base) ? ' (dup)' : ''}`);
    seen.add(base);
  }
  await new Promise((r) => setTimeout(r, 250));
}
const parsedSpanH = (ok[0].blockTime - ok[Math.min(parseN, ok.length) - 1].blockTime) / 3600;
console.log(`parsed ${Math.min(parseN, ok.length)} tx over ${parsedSpanH.toFixed(2)} h: ${grads} graduations = ${(grads / parsedSpanH).toFixed(1)}/h, ~${((grads / parsedSpanH) * 24).toFixed(0)}/day`);

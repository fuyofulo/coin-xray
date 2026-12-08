// Dev probe: walk a mint's own signatures back to its first transaction; print the first 15 s with who gained tokens.
// Usage: node scripts/launch_probe.mjs <mint> [maxPages=40]
const RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const [mint, maxPages = '40'] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let calls = 0;
async function rpc(method, params) {
  for (let a = 0; ; a++) {
    calls++;
    await sleep(330);
    const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    if (r.status === 429 && a < 5) { await sleep(1500 * 2 ** a); continue; }
    const j = await r.json();
    if (j.error) throw new Error(`${method}: ${JSON.stringify(j.error)}`);
    return j.result;
  }
}
const t0 = Date.now();
let before, all = [];
for (let page = 0; page < +maxPages; page++) {
  const sigs = await rpc('getSignaturesForAddress', [mint, { limit: 1000, before }]);
  all.push(...sigs);
  if (sigs.length < 1000) break;
  before = sigs.at(-1).signature;
}
const oldest = all.at(-1);
console.log('mint sigs', all.length, 'oldest', new Date(oldest.blockTime * 1000).toISOString(), 'newest', new Date(all[0].blockTime * 1000).toISOString(), `${calls} calls ${Date.now() - t0} ms`);
const early = all.filter((s) => s.blockTime - oldest.blockTime <= 15 && !s.err).reverse();
console.log('ok txs in first 15 s:', early.length);
for (const s of early.slice(0, 25)) {
  const tx = await rpc('getTransaction', [s.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }]);
  const pre = new Map((tx.meta.preTokenBalances ?? []).filter((b) => b.mint === mint).map((b) => [b.owner, b.uiTokenAmount.uiAmount ?? 0]));
  const gains = (tx.meta.postTokenBalances ?? []).filter((b) => b.mint === mint)
    .map((b) => [b.owner, (b.uiTokenAmount.uiAmount ?? 0) - (pre.get(b.owner) ?? 0)])
    .filter(([, d]) => Math.abs(d) > 1).map(([o, d]) => `${o.slice(0, 6)} ${(d / 1e7).toFixed(2)}%`);
  const logs = (tx.meta.logMessages ?? []).filter((l) => /Instruction: (Create|Buy|Sell|Migrate|CreatePool)/.test(l)).map((l) => l.split('Instruction: ')[1]);
  console.log(`+${s.blockTime - oldest.blockTime}s slot ${s.slot} payer ${tx.transaction.message.accountKeys[0].pubkey.slice(0, 6)} [${[...new Set(logs)].join(',')}] ${gains.join(' ')}`);
}
console.log(`${calls} calls ${Date.now() - t0} ms`);

// Print a compact summary of /api/xray/<coin> from the local dev server.
// Usage: node scripts/show.mjs <coin> [port]
const coin = process.argv[2];
const port = process.argv[3] || '3123';
let j;
for (let i = 0; i < 60; i++) {
  try {
    const r = await fetch(`http://localhost:${port}/api/xray/${coin}`);
    j = await r.json();
    break;
  } catch { await new Promise((r) => setTimeout(r, 2000)); }
}
if (!j) { console.log('server not up'); process.exit(1); }
if (j.error) { console.log('ERROR', j.error); process.exit(1); }
const { meta, xray: x, usage } = j;
const k = (v) => (v == null ? '-' : Math.abs(v) >= 1000 ? `$${(v / 1000).toFixed(1)}k` : v.toFixed ? v.toFixed(2) : v);
console.log(`${meta.symbol} ${meta.name} plan=${meta.plan} gated=[${meta.gated}] pool=${meta.pool?.slice(0, 6)} dex=${meta.dex} grad=${meta.graduatedAt} poolEst=${meta.poolTokensEstimated}`);
console.log(`history from ${meta.historyFrom ? new Date(meta.historyFrom).toISOString() : '-'}; calls today ${usage.calls}/${usage.cap}`);
const s = x.stats;
console.log(`mcap ${k(s.mcap)} (${s.mcapChange5mPct?.toFixed(1)}% 5m) ath ${k(s.ath)} liq ${k(meta.liquidityUsd)} vol1h ${k(s.vol1h)} b/s5m ${s.buys5m}/${s.sells5m} holders ${s.holders} (+${s.holdersDelta15m}) last ${(s.lastTradeAgoMs / 1000).toFixed(0)}s`);
console.log(`minutes ${x.minutes.length} (first ${new Date(x.minutes[0]?.t).toISOString().slice(11, 16)}), marks: ${x.marks.map((m) => m.label).join(' | ') || '-'}`);
console.log('groups: ' + x.groups.map((g) => `${g.key} ${g.pct.toFixed(1)} (${g.d5m.toFixed(1)}/${g.d15m.toFixed(1)})`).join('  '));
console.log('flows15m: ' + (x.flows15m.map((f) => `${f.from}>${f.to} ${f.pct.toFixed(1)}`).join('  ') || '-'));
console.log('tiles: ' + JSON.stringify(x.tiles, (key, v) => (typeof v === 'number' ? +v.toFixed(2) : v)));
console.log('feed:');
for (const r of x.feed.slice(0, 8)) console.log(`  ${new Date(r.t).toISOString().slice(11, 19)} ${r.side.padEnd(4)} $${r.usd.toFixed(0).padStart(5)} mc ${k(r.mcap)} ${r.tags.join(',').padEnd(10)} ${r.wallet.slice(0, 6)} bag ${r.bagSoldPct == null ? '-' : r.bagSoldPct.toFixed(0) + '%'}`);
console.log('notes: ' + x.notes.join(' / '));

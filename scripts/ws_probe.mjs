// Probe: follow every PumpSwap pool graduated in the last H hours on free Solana WebSockets (logsSubscribe per pool),
// for S seconds. Counts subscriptions accepted, notes, trades decoded from the logs, and bytes. A few MB of internet.
//
//   node scripts/ws_probe.mjs [seconds=180] [hours=3]
import { readFileSync } from 'node:fs';
import crypto from 'node:crypto';

const SECS = Number(process.argv[2] || 180);
const HOURS = Number(process.argv[3] || 3);
const NODES = ['wss://api.mainnet-beta.solana.com', 'wss://solana-rpc.publicnode.com'];
const disc = (n) => crypto.createHash('sha256').update(`event:${n}`).digest().subarray(0, 8);
const BUY = disc('BuyEvent');
const SELL = disc('SellEvent');

const s = JSON.parse(readFileSync('.data/bonded.json', 'utf8'));
const pools = Object.values(s.grads).filter((g) => g.t > Date.now() - HOURS * 3600e3).map((g) => g.pool);
console.log(`${pools.length} pools graduated in the last ${HOURS} h`);

const stat = NODES.map((url) => ({ url, ok: 0, refused: 0, notes: 0, trades: 0, sells: 0, bytes: 0, err: '' }));
const half = Math.ceil(pools.length / NODES.length);
await Promise.all(NODES.map((url, n) => new Promise((done) => {
  const st = stat[n];
  const mine = pools.slice(n * half, (n + 1) * half);
  const ws = new WebSocket(url);
  const timer = setTimeout(() => { ws.close(); done(); }, SECS * 1000);
  ws.onopen = () => mine.forEach((p, i) => ws.send(JSON.stringify({ jsonrpc: '2.0', id: i + 1, method: 'logsSubscribe', params: [{ mentions: [p] }, { commitment: 'confirmed' }] })));
  ws.onmessage = (ev) => {
    st.bytes += ev.data.length;
    const m = JSON.parse(ev.data);
    if (m.id) { if (m.error) { st.refused++; st.err = JSON.stringify(m.error).slice(0, 120); } else st.ok++; return; }
    const v = m?.params?.result?.value;
    if (!v || v.err) return;
    st.notes++;
    for (const l of v.logs || []) {
      if (!l.startsWith('Program data: ')) continue;
      const d = Buffer.from(l.slice(14), 'base64').subarray(0, 8);
      if (d.equals(BUY)) st.trades++;
      else if (d.equals(SELL)) { st.trades++; st.sells++; }
    }
  };
  ws.onerror = (e) => { st.err = e.message || 'ws error'; };
  ws.onclose = () => { clearTimeout(timer); done(); };
})));
for (const st of stat) {
  const mbH = (st.bytes / 1e6) * (3600 / SECS);
  console.log(`${st.url}: subs ok ${st.ok}, refused ${st.refused}, notes ${st.notes}, trades ${st.trades} (${st.sells} sells), ` +
    `${(st.bytes / 1e6).toFixed(2)} MB -> ~${mbH.toFixed(0)} MB/h ${st.err ? 'err ' + st.err : ''}`);
}
const tot = stat.reduce((a, x) => a + x.bytes, 0);
console.log(`total ~${((tot / 1e9) * (3600 / SECS) * 24).toFixed(1)} GB/day at this rate for ${pools.length} pools`);

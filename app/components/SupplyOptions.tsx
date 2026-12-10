'use client';

// Design options for the supply map, drawn from the same data the coin page has.
// Shown side by side at /lab/supply; the one the owner picks moves into Terminal.

import type { CoinMeta } from '@/lib/source';
import type { GroupKey, Xray } from '@/lib/types';

export type Resp = { meta: CoinMeta; xray: Xray };

const COLOR: Record<GroupKey, string> = { pool: '#2b3747', launch: '#f2b33d', top: '#9d7cff', dev: '#eef2f6', rest: '#2fc4a8' };
const INK: Record<GroupKey, string> = { pool: '#c9d1dc', launch: '#1a1305', top: '#120c26', dev: '#0b0e12', rest: '#04201a' };
const LABEL: Record<GroupKey, string> = { pool: 'pool', launch: 'launch buyers', top: 'top 10', dev: 'dev', rest: 'everyone else' };
const ORDER: GroupKey[] = ['pool', 'launch', 'top', 'dev', 'rest'];
const UP = '#3da5ff';
const DOWN = '#ff6b4a';
const W = 496; // drawing width inside a ~520 px panel

export type Wal = { rank: number; address: string; pct: number; tag: string | null; d15m: number | null; g: GroupKey };

export const sgn = (v: number, dp = 1) => `${v > 0 ? '+' : ''}${v.toFixed(dp)}`;
export const dcol = (v: number | null | undefined) => (v == null || Math.abs(v) < 0.05 ? 'var(--dim)' : v > 0 ? UP : DOWN);
export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export function groupsOf(x: Xray) {
  return ORDER.map((k) => x.groups.find((g) => g.key === k) ?? { key: k, pct: 0, d5m: 0, d15m: 0 });
}

// wallets we track, coloured by the group they count in
export function walletsOf(x: Xray): Wal[] {
  const top = x.chain?.top ?? [];
  return top.map((h) => ({
    rank: h.rank, address: h.address, pct: h.pct, tag: h.tag, d15m: h.d15m,
    g: h.tag === 'BUNDLE' ? 'launch' : h.tag === 'DEV' ? 'dev' : h.rank <= 10 ? 'top' : 'rest',
  }));
}

// one line of plain facts per group: what the tiles say today, folded into the map
function factsOf(d: Resp): Record<GroupKey, string> {
  const { xray, meta } = d;
  const c = xray.chain;
  return {
    pool: `${meta.dex ?? 'pool'} · liquidity side of the coin`,
    launch: c?.bundle ? `${c.bundle.wallets} wallets got ${c.bundle.boughtPct.toFixed(1)}% at launch · ${c.bundle.soldOut} sold out` : 'first buyers',
    top: c?.biggest ? `biggest ${c.biggest.pct.toFixed(2)}%${c.biggest.dropIfSoldPct != null ? ` · selling it all moves price ${c.biggest.dropIfSoldPct.toFixed(0)}%` : ''}` : '10 biggest wallets',
    dev: c?.dev?.boughtPct != null ? `bought ${c.dev.boughtPct.toFixed(2)}% at launch` : 'creator wallet',
    rest: xray.stats.holders != null ? `${xray.stats.holders.toLocaleString('en-US')} holders${xray.stats.holdersDelta15m != null ? ` · ${sgn(xray.stats.holdersDelta15m, 0)} in 15m` : ''}` : 'everyone else',
  };
}

const Head = ({ title, sub, right }: { title: string; sub?: string; right?: string }) => (
  <div style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '7px 12px', borderBottom: '1px solid var(--line)', fontSize: 10.5, letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--mute)', fontWeight: 600 }}>
    <b style={{ color: 'var(--text)', fontWeight: 600 }}>{title}</b>
    {sub && <span>{sub}</span>}
    {right && <span style={{ marginLeft: 'auto' }}>{right}</span>}
  </div>
);

// ---- A: then and now ----------------------------------------------------------
// Two bars of the whole supply, 15 minutes ago and now; ribbons show each group growing or shrinking.
export function ThenNow({ d }: { d: Resp }) {
  const gs = groupsOf(d.xray);
  const facts = factsOf(d);
  const seg = (vals: number[]) => {
    const tot = vals.reduce((a, b) => a + Math.max(0, b), 0) || 1;
    let at = 0;
    return vals.map((v) => { const w = (Math.max(0, v) / tot) * W; const s = { x: at, w }; at += w; return s; });
  };
  const then = seg(gs.map((g) => g.pct - g.d15m));
  const now = seg(gs.map((g) => g.pct));
  const yT = 16, hT = 12, yN = 74, hN = 30;
  return (
    <div>
      <Head title="Who holds" sub="% of supply" right="15m ago → now" />
      <div style={{ padding: 12 }}>
        <svg width="100%" viewBox={`0 0 ${W} ${yN + hN + 2}`} role="img" aria-label="Supply by group, 15 minutes ago and now">
          <text x={0} y={yT - 5} fill="var(--dim)" fontSize={10}>15m ago</text>
          <text x={0} y={yN - 5} fill="var(--mute)" fontSize={10}>now</text>
          {gs.map((g, i) => (
            <g key={g.key}>
              <path d={`M${then[i].x},${yT + hT} L${then[i].x + then[i].w},${yT + hT} L${now[i].x + now[i].w},${yN} L${now[i].x},${yN} Z`} fill={COLOR[g.key]} opacity={0.16} />
              <rect x={then[i].x} y={yT} width={Math.max(0, then[i].w - 1)} height={hT} fill={COLOR[g.key]} opacity={0.55} />
              <rect x={now[i].x} y={yN} width={Math.max(0, now[i].w - 1)} height={hN} fill={COLOR[g.key]} />
              {now[i].w > 36 && <text x={now[i].x + 6} y={yN + 19} fill={INK[g.key]} fontSize={11} fontWeight={600}>{g.pct.toFixed(1)}</text>}
            </g>
          ))}
        </svg>
        <div style={{ marginTop: 10 }}>
          {gs.map((g) => (
            <div key={g.key} style={{ display: 'grid', gridTemplateColumns: '10px 1fr 46px 52px', gap: 8, alignItems: 'center', padding: '5px 0', borderBottom: '1px solid var(--line2)' }}>
              <span style={{ width: 8, height: 8, background: COLOR[g.key] }} />
              <span style={{ lineHeight: 1.25, minWidth: 0 }}>
                <span style={{ color: 'var(--text)' }}>{LABEL[g.key]}</span>
                <span style={{ display: 'block', color: 'var(--dim)', fontSize: 10.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{facts[g.key]}</span>
              </span>
              <span style={{ textAlign: 'right', color: 'var(--bright)' }}>{g.pct.toFixed(1)}%</span>
              <span style={{ textAlign: 'right', color: dcol(g.d15m) }}>{sgn(g.d15m)} <span style={{ color: 'var(--dim)', fontSize: 10 }}>15m</span></span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---- B: wallet treemap ----------------------------------------------------------
type Box = { x: number; y: number; w: number; h: number };
type Item<T> = { v: number; data: T };

// squarified treemap: items laid out in rows that keep each box close to square
export function squarify<T>(items: Item<T>[], r: Box): (Box & { data: T })[] {
  const total = items.reduce((a, b) => a + b.v, 0);
  if (!total || r.w <= 0 || r.h <= 0) return [];
  const scale = (r.w * r.h) / total;
  const rest = items.filter((i) => i.v > 0).sort((a, b) => b.v - a.v).map((i) => ({ a: i.v * scale, data: i.data }));
  const out: (Box & { data: T })[] = [];
  let { x, y, w, h } = r;
  let row: typeof rest = [];
  const worst = (rw: typeof rest, side: number) => {
    const s = rw.reduce((p, q) => p + q.a, 0);
    const mx = Math.max(...rw.map((q) => q.a)), mn = Math.min(...rw.map((q) => q.a));
    return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn));
  };
  const place = () => {
    const s = row.reduce((p, q) => p + q.a, 0);
    if (w >= h) {
      const cw = s / h; let yy = y;
      for (const q of row) { const ih = q.a / cw; out.push({ x, y: yy, w: cw, h: ih, data: q.data }); yy += ih; }
      x += cw; w -= cw;
    } else {
      const rh = s / w; let xx = x;
      for (const q of row) { const iw = q.a / rh; out.push({ x: xx, y, w: iw, h: rh, data: q.data }); xx += iw; }
      y += rh; h -= rh;
    }
    row = [];
  };
  while (rest.length) {
    const side = Math.min(w, h);
    if (!row.length || worst([...row, rest[0]], side) <= worst(row, side)) row.push(rest.shift()!);
    else place();
  }
  if (row.length) place();
  return out;
}

type Cell = { g: GroupKey; label: string; pct: number; d15m: number | null; many?: number; title: string };

export function Treemap({ d }: { d: Resp }) {
  const gs = groupsOf(d.xray);
  const ws = walletsOf(d.xray);
  const H = 300;
  const holders = d.xray.stats.holders ?? 0;
  const groupBoxes = squarify(gs.map((g) => ({ v: Math.max(0, g.pct), data: g })), { x: 0, y: 0, w: W, h: H });
  const cells: (Box & { data: Cell })[] = [];
  for (const gb of groupBoxes) {
    const g = gb.data;
    const mine = ws.filter((w) => w.g === g.key);
    const items: Item<Cell>[] = mine.map((w) => ({ v: w.pct, data: { g: g.key, label: w.tag ?? `#${w.rank}`, pct: w.pct, d15m: w.d15m, title: `${short(w.address)} · ${w.pct.toFixed(2)}%` } }));
    const left = g.pct - mine.reduce((a, b) => a + b.pct, 0);
    if (g.key === 'pool') items.push({ v: g.pct, data: { g: 'pool', label: `pool · ${d.meta.dex ?? ''}`, pct: g.pct, d15m: g.d15m, title: 'the pool' } });
    else if (left > 0.05) {
      const n = g.key === 'rest' ? Math.max(0, holders - ws.length - 1) : g.key === 'launch' ? Math.max(0, (d.xray.chain?.bundle?.wallets ?? 0) - mine.length) : 0;
      items.push({ v: left, data: { g: g.key, label: g.key === 'rest' ? `${n.toLocaleString('en-US')} other wallets` : `${n} more`, pct: left, d15m: null, many: n, title: `${n} wallets, ${left.toFixed(1)}%` } });
    }
    cells.push(...squarify(items, gb));
  }
  return (
    <div>
      <Head title="Who holds" sub="1 box = 1 wallet, area = share" right="Δ 15m" />
      <div style={{ padding: 12 }}>
        <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Every tracked wallet as a box sized by its share of supply">
          <defs>
            <pattern id="many" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="#1f8a77" /><circle cx="3" cy="3" r="1" fill="#2fc4a8" /></pattern>
          </defs>
          {cells.map((c, i) => {
            const k = c.data;
            const fill = k.many != null && k.g === 'rest' ? 'url(#many)' : COLOR[k.g];
            const ink = k.many != null && k.g === 'rest' ? '#e6fff8' : INK[k.g];
            const big = c.w > 44 && c.h > 30;
            return (
              <g key={i}>
                <rect x={c.x + 0.5} y={c.y + 0.5} width={Math.max(0, c.w - 1.5)} height={Math.max(0, c.h - 1.5)} fill={fill} opacity={k.many != null && k.g !== 'rest' ? 0.55 : 1}><title>{k.title}</title></rect>
                {big && <text x={c.x + 6} y={c.y + 14} fill={ink} fontSize={10} opacity={0.8}>{k.label}</text>}
                {big && <text x={c.x + 6} y={c.y + 28} fill={ink} fontSize={12} fontWeight={700}>{k.pct.toFixed(k.pct >= 10 ? 1 : 2)}%</text>}
                {big && c.h > 44 && k.d15m != null && Math.abs(k.d15m) >= 0.05 && (
                  <text x={c.x + 6} y={c.y + 42} fill={k.g === 'pool' ? (k.d15m < 0 ? DOWN : UP) : k.d15m < 0 ? '#b3261e' : '#0b4f8a'} fontSize={10} fontWeight={700}>{sgn(k.d15m, 2)}</text>
                )}
              </g>
            );
          })}
        </svg>
        <Legend />
      </div>
    </div>
  );
}

const Legend = () => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 8, color: 'var(--mute)', fontSize: 10.5 }}>
    {ORDER.map((k) => <span key={k}><span style={{ display: 'inline-block', width: 8, height: 8, background: COLOR[k], marginRight: 5 }} />{LABEL[k]}</span>)}
  </div>
);

// ---- C: bubbles -------------------------------------------------------------------
// One circle per wallet, area = share. Launch wallets cluster and are tied together; a dashed ring is the size it had 15 minutes ago.
export function Bubbles({ d }: { d: Resp }) {
  const gs = groupsOf(d.xray);
  const ws = walletsOf(d.xray);
  const pool = gs[0];
  const H = 300;
  type B = { id: string; g: GroupKey; pct: number; was: number; r: number; rw: number; x: number; y: number; label: string; title: string };
  const raw: Omit<B, 'r' | 'rw' | 'x' | 'y'>[] = [
    { id: 'pool', g: 'pool', pct: pool.pct, was: pool.pct - pool.d15m, label: 'pool', title: `pool ${pool.pct.toFixed(1)}%` },
    ...ws.map((w) => ({ id: w.address, g: w.g, pct: w.pct, was: w.pct - (w.d15m ?? 0), label: w.tag ?? `#${w.rank}`, title: `${short(w.address)} · ${w.pct.toFixed(2)}%` })),
  ];
  const S = raw.reduce((a, b) => a + Math.max(b.pct, b.was), 0) || 1;
  const k = Math.sqrt((0.42 * W * H) / (Math.PI * S));
  const order: GroupKey[] = ['pool', 'top', 'launch', 'dev', 'rest'];
  const sorted = [...raw].sort((a, b) => order.indexOf(a.g) - order.indexOf(b.g) || b.pct - a.pct);
  const placed: B[] = [];
  const anchor = new Map<GroupKey, { x: number; y: number }>();
  for (const b of sorted) {
    const r = k * Math.sqrt(Math.max(0, b.pct));
    const rw = k * Math.sqrt(Math.max(0, b.was));
    const room = Math.max(r, rw) + 2;
    const a = anchor.get(b.g) ?? { x: 0, y: 0 };
    let px = a.x, py = a.y;
    for (let t = 0; t < 400; t += 0.12) {
      px = a.x + 1.6 * t * Math.cos(t);
      py = a.y + 1.6 * t * Math.sin(t) * 0.75;
      if (placed.every((p) => Math.hypot(p.x - px, p.y - py) >= room + Math.max(p.r, p.rw))) break;
    }
    placed.push({ ...b, r, rw, x: px, y: py });
    if (!anchor.has(b.g)) anchor.set(b.g, { x: px, y: py });
  }
  // fit into the box
  const minX = Math.min(...placed.map((p) => p.x - Math.max(p.r, p.rw))), maxX = Math.max(...placed.map((p) => p.x + Math.max(p.r, p.rw)));
  const minY = Math.min(...placed.map((p) => p.y - Math.max(p.r, p.rw))), maxY = Math.max(...placed.map((p) => p.y + Math.max(p.r, p.rw)));
  const s = Math.min(1.4, (W - 8) / (maxX - minX), (H - 8) / (maxY - minY));
  const ox = (W - (maxX - minX) * s) / 2 - minX * s, oy = (H - (maxY - minY) * s) / 2 - minY * s;
  const P = placed.map((p) => ({ ...p, x: p.x * s + ox, y: p.y * s + oy, r: p.r * s, rw: p.rw * s }));
  const launch = P.filter((p) => p.g === 'launch');
  const hub = launch[0];
  const listed = ws.reduce((a, b) => a + b.pct, 0) + pool.pct;
  const others = Math.max(0, (d.xray.stats.holders ?? 0) - ws.length - 1);
  return (
    <div>
      <Head title="Who holds" sub="1 circle = 1 wallet" right="dashed = size 15m ago" />
      <div style={{ padding: 12 }}>
        <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Each tracked wallet as a circle sized by its share of supply">
          {hub && launch.slice(1).map((p) => <line key={p.id} x1={hub.x} y1={hub.y} x2={p.x} y2={p.y} stroke={COLOR.launch} strokeOpacity={0.35} strokeWidth={1} />)}
          {P.map((p) => (
            <g key={p.id}>
              {p.rw > p.r + 0.5 && <circle cx={p.x} cy={p.y} r={p.rw} fill="none" stroke={DOWN} strokeOpacity={0.8} strokeDasharray="3 3" />}
              <circle cx={p.x} cy={p.y} r={Math.max(1.5, p.r)} fill={COLOR[p.g]} stroke="#07090c" strokeWidth={1}><title>{p.title}</title></circle>
              {p.r > 15 && <text x={p.x} y={p.y + (p.r > 24 ? -2 : 4)} textAnchor="middle" fill={INK[p.g]} fontSize={p.r > 40 ? 12 : 10} fontWeight={700}>{p.pct.toFixed(p.pct >= 10 ? 1 : 2)}%</text>}
              {p.r > 24 && <text x={p.x} y={p.y + 11} textAnchor="middle" fill={INK[p.g]} fontSize={9} opacity={0.75}>{p.label}</text>}
            </g>
          ))}
        </svg>
        <div style={{ color: 'var(--mute)', fontSize: 10.5, marginTop: 6 }}>
          Not drawn: {Math.max(0, 100 - listed).toFixed(1)}% spread across {others.toLocaleString('en-US')} smaller wallets.
        </div>
        <Legend />
      </div>
    </div>
  );
}

// ---- D: skyline ---------------------------------------------------------------------
// The biggest wallets as columns, biggest first; a dashed outline is what a wallet held 15 minutes ago.
// The line is the running total: how much the top N hold together.
export function Skyline({ d }: { d: Resp }) {
  const gs = groupsOf(d.xray);
  const ws = walletsOf(d.xray).slice(0, 20);
  const H = 250, base = 210, x0 = 70;
  const colW = (W - x0) / Math.max(1, ws.length);
  const maxP = Math.max(0.1, ...ws.map((w) => Math.max(w.pct, w.pct - (w.d15m ?? 0))));
  const yOf = (p: number) => base - (p / maxP) * 170;
  const cumPts = ws.map((w, i) => ({ x: x0 + colW * (i + 0.5), c: ws.slice(0, i + 1).reduce((a, b) => a + b.pct, 0) }));
  const cMax = Math.max(1, cumPts.at(-1)?.c ?? 0);
  const yC = (c: number) => base - (c / cMax) * 190;
  // whole supply as one stacked column on the left
  const hOf = (p: number) => (Math.max(0, p) / 100) * 200;
  const stack = gs.map((g, i) => { const h = hOf(g.pct); const below = gs.slice(0, i).reduce((a, b) => a + hOf(b.pct), 0); return { g, y: base - below - h, h }; });
  const at10 = cumPts[9], at20 = cumPts[cumPts.length - 1];
  return (
    <div>
      <Head title="Who holds" sub="biggest wallets, % of supply" right="dashed = 15m ago" />
      <div style={{ padding: 12 }}>
        <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="The 20 biggest wallets as columns, with a running total">
          {stack.map((s) => <rect key={s.g.key} x={0} y={s.y} width={34} height={Math.max(0, s.h - 1)} fill={COLOR[s.g.key]}><title>{`${LABEL[s.g.key]} ${s.g.pct.toFixed(1)}%`}</title></rect>)}
          <text x={17} y={base + 14} textAnchor="middle" fill="var(--dim)" fontSize={9}>all</text>
          <line x1={x0 - 10} y1={base} x2={W} y2={base} stroke="var(--line)" />
          {ws.map((w, i) => {
            const x = x0 + colW * i + 2, bw = colW - 4;
            const was = w.pct - (w.d15m ?? 0);
            return (
              <g key={w.address}>
                {was > w.pct + 0.01 && <rect x={x} y={yOf(was)} width={bw} height={base - yOf(was)} fill="none" stroke={DOWN} strokeDasharray="3 2" />}
                <rect x={x} y={yOf(w.pct)} width={bw} height={base - yOf(w.pct)} fill={COLOR[w.g]}><title>{`#${w.rank} ${short(w.address)} ${w.pct.toFixed(2)}%${w.tag ? ` · ${w.tag}` : ''}`}</title></rect>
                {(i === 0 || (i + 1) % 5 === 0) && <text x={x + bw / 2} y={base + 14} textAnchor="middle" fill="var(--dim)" fontSize={9}>{i + 1}</text>}
              </g>
            );
          })}
          <polyline points={cumPts.map((p) => `${p.x},${yC(p.c)}`).join(' ')} fill="none" stroke="#c9d1dc" strokeOpacity={0.7} strokeWidth={1.2} />
          {at10 && <g><circle cx={at10.x} cy={yC(at10.c)} r={3} fill="#c9d1dc" /><text x={at10.x - 6} y={yC(at10.c) - 8} textAnchor="end" fill="var(--text)" fontSize={10.5}>top 10 hold {at10.c.toFixed(1)}%</text></g>}
          {at20 && <g><circle cx={at20.x} cy={yC(at20.c)} r={3} fill="#c9d1dc" /><text x={at20.x - 4} y={yC(at20.c) - 8} textAnchor="end" fill="var(--text)" fontSize={10.5}>top {ws.length}: {at20.c.toFixed(1)}%</text></g>}
          <text x={x0} y={H - 6} fill="var(--dim)" fontSize={9}>wallet rank →</text>
        </svg>
        <Legend />
      </div>
    </div>
  );
}

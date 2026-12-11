'use client';

// Wallet treemap for the supply map, with a choice of how tiles are separated.
// Shown at /lab/supply next to the 1%-cell map; the one the owner picks moves into Terminal.

import type { CoinMeta } from '@/lib/source';
import type { GroupKey, Xray } from '@/lib/types';

export type Resp = { meta: CoinMeta; xray: Xray };

// how neighbouring tiles are told apart
//   gap:     dark gap between every tile (round 1)
//   tone:    tiles touch; a thin line in a darker shade of the tile's own colour
//   cushion: tiles touch, no line; each tile darkens gently towards its edges
//   grouped: a gap only between groups; tone lines between wallets inside a group
export type Sep = 'gap' | 'tone' | 'cushion' | 'grouped';

const COLOR: Record<GroupKey, string> = { pool: '#2b3747', launch: '#f2b33d', top: '#9d7cff', dev: '#eef2f6', rest: '#2fc4a8' };
const MANY_REST = '#1f8a77';
const INK: Record<GroupKey, string> = { pool: '#c9d1dc', launch: '#1a1305', top: '#120c26', dev: '#0b0e12', rest: '#04201a' };
const LABEL: Record<GroupKey, string> = { pool: 'pool', launch: 'launch buyers', top: 'top 10', dev: 'dev', rest: 'everyone else' };
const ORDER: GroupKey[] = ['pool', 'launch', 'top', 'dev', 'rest'];
const UP = '#3da5ff';
const DOWN = '#ff6b4a';
const W = 496; // drawing width inside a ~520 px panel

type Wal = { rank: number; address: string; pct: number; tag: string | null; d15m: number | null; g: GroupKey };

const sgn = (v: number, dp = 1) => `${v > 0 ? '+' : ''}${v.toFixed(dp)}`;
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

// mix a #rrggbb colour towards black by f (0..1)
function darker(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s: number) => Math.round(((n >> s) & 255) * (1 - f)).toString(16).padStart(2, '0');
  return `#${ch(16)}${ch(8)}${ch(0)}`;
}

function groupsOf(x: Xray) {
  return ORDER.map((k) => x.groups.find((g) => g.key === k) ?? { key: k, pct: 0, d5m: 0, d15m: 0 });
}

// wallets we track, coloured by the group they count in
function walletsOf(x: Xray): Wal[] {
  const top = x.chain?.top ?? [];
  return top.map((h) => ({
    rank: h.rank, address: h.address, pct: h.pct, tag: h.tag, d15m: h.d15m,
    g: h.tag === 'BUNDLE' ? 'launch' : h.tag === 'DEV' ? 'dev' : h.rank <= 10 ? 'top' : 'rest',
  }));
}

const Head = ({ title, sub, right }: { title: string; sub?: string; right?: string }) => (
  <div style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '7px 12px', borderBottom: '1px solid var(--line)', fontSize: 10.5, letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--mute)', fontWeight: 600 }}>
    <b style={{ color: 'var(--text)', fontWeight: 600 }}>{title}</b>
    {sub && <span>{sub}</span>}
    {right && <span style={{ marginLeft: 'auto' }}>{right}</span>}
  </div>
);

type Box = { x: number; y: number; w: number; h: number };
type Item<T> = { v: number; data: T };

// squarified treemap: items laid out in rows that keep each box close to square
function squarify<T>(items: Item<T>[], r: Box): (Box & { data: T })[] {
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

export function Treemap({ d, sep = 'gap' }: { d: Resp; sep?: Sep }) {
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
    // grouped: groups sit apart from each other, wallets inside touch
    const area = sep === 'grouped' ? { x: gb.x + 1.5, y: gb.y + 1.5, w: Math.max(0, gb.w - 3), h: Math.max(0, gb.h - 3) } : gb;
    cells.push(...squarify(items, area));
  }
  const tone = sep === 'tone' || sep === 'grouped';
  return (
    <div>
      <Head title="Who holds" sub="1 box = 1 wallet, area = share" right="Δ 15m" />
      <div style={{ padding: 12 }}>
        <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Every tracked wallet as a box sized by its share of supply">
          <defs>
            <pattern id={`many-${sep}`} width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill={MANY_REST} /><circle cx="3" cy="3" r="1" fill={COLOR.rest} /></pattern>
            <filter id="soft-edge" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="2.2" /></filter>
            {sep === 'cushion' && cells.map((c, i) => <clipPath key={i} id={`tile-${i}`}><rect x={c.x} y={c.y} width={c.w} height={c.h} /></clipPath>)}
          </defs>
          {cells.map((c, i) => {
            const k = c.data;
            const manyRest = k.many != null && k.g === 'rest';
            const fill = manyRest ? `url(#many-${sep})` : COLOR[k.g];
            const ink = manyRest ? '#e6fff8' : INK[k.g];
            const big = c.w > 44 && c.h > 30;
            const r = sep === 'gap'
              ? { x: c.x + 0.5, y: c.y + 0.5, w: Math.max(0, c.w - 1.5), h: Math.max(0, c.h - 1.5) }
              : { x: c.x, y: c.y, w: c.w, h: c.h };
            const line = darker(manyRest ? MANY_REST : COLOR[k.g], k.g === 'pool' ? 0.45 : 0.32);
            return (
              <g key={i}>
                <rect x={r.x} y={r.y} width={r.w} height={r.h} fill={fill} opacity={k.many != null && k.g !== 'rest' ? 0.55 : 1}
                  stroke={tone ? line : undefined} strokeWidth={tone ? 0.75 : undefined}><title>{k.title}</title></rect>
                {sep === 'cushion' && (
                  <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke={darker(manyRest ? MANY_REST : COLOR[k.g], 0.55)} strokeWidth={6}
                    filter="url(#soft-edge)" clipPath={`url(#tile-${i})`} pointerEvents="none" />
                )}
                {!big && c.w > 64 && c.h >= 15 && <text x={c.x + 6} y={c.y + c.h / 2 + 3.5} fill={ink} fontSize={10}>{k.label} <tspan fontWeight={700}>{k.pct.toFixed(2)}%</tspan></text>}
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

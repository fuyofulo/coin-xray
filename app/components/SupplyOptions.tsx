'use client';

// Wallet treemap for the supply map, with a choice of palette and of thin lines or none between tiles.
// Shown at /lab/supply; the one the owner picks moves into Terminal.

import type { CoinMeta } from '@/lib/source';
import type { GroupKey, Xray } from '@/lib/types';

export type Resp = { meta: CoinMeta; xray: Xray };
export type Palette = { name: string; what: string; c: Record<GroupKey, string> };

export const PALETTES: Palette[] = [
  {
    name: 'original',
    what: 'Today’s colours, solid fills (no dots).',
    c: { pool: '#2b3747', launch: '#f2b33d', top: '#9d7cff', dev: '#eef2f6', rest: '#2fc4a8' },
  },
  {
    name: 'quiet crowd',
    what: 'Pool and everyone else go dark and calm; launch buyers, top 10 and dev stay bright, so the eye lands on the wallets that can move the price.',
    c: { pool: '#262c33', launch: '#f2b33d', top: '#b48cff', dev: '#f4f6f8', rest: '#2d5873' },
  },
  {
    name: 'warm risk, cool crowd',
    what: 'Concentrated holders in warm colours (orange, pink, yellow), the crowd in blue, the pool grey.',
    c: { pool: '#2e3540', launch: '#ff9440', top: '#ff5d8f', dev: '#ffe066', rest: '#3d6fc4' },
  },
  {
    name: 'colour-blind safe',
    what: 'Okabe–Ito colours, which stay distinct for the common kinds of colour blindness.',
    c: { pool: '#3a424d', launch: '#e69f00', top: '#cc79a7', dev: '#f0e442', rest: '#0072b2' },
  },
];

const LABEL: Record<GroupKey, string> = { pool: 'pool', launch: 'launch buyers', top: 'top 10', dev: 'dev', rest: 'everyone else' };
const ORDER: GroupKey[] = ['pool', 'launch', 'top', 'dev', 'rest'];
const W = 496; // drawing width inside a ~520 px panel

type Wal = { rank: number; address: string; pct: number; tag: string | null; d15m: number | null; g: GroupKey };

const sgn = (v: number, dp = 1) => `${v > 0 ? '+' : ''}${v.toFixed(dp)}`;
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

const rgb = (hex: string) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
// mix colour a towards colour b by f (0..1)
function mix(a: string, b: string, f: number) {
  const x = rgb(a), y = rgb(b);
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * f).toString(16).padStart(2, '0')).join('')}`;
}
// relative luminance (WCAG)
function lum(hex: string) {
  const [r, g, b] = rgb(hex).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
// dark ink on light tiles, light ink on dark ones (whichever has more contrast)
const isLight = (hex: string) => lum(hex) > 0.18;
// a nearby shade: towards black on light tiles, towards white on dark ones
const shade = (hex: string, f: number) => mix(hex, isLight(hex) ? '#000000' : '#ffffff', f);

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

// no lines: wallets inside one group get lighter tints of the group colour (never darker),
// so neighbours (placed one after another) differ while every tile reads as its group
const TINTS = [0, 0.12, 0.22, 0.06, 0.17];

export function Treemap({ d, palette = PALETTES[0], lines = true }: { d: Resp; palette?: Palette; lines?: boolean }) {
  const C = palette.c;
  const gs = groupsOf(d.xray);
  const ws = walletsOf(d.xray);
  const H = 300;
  const holders = d.xray.stats.holders ?? 0;
  const groupBoxes = squarify(gs.map((g) => ({ v: Math.max(0, g.pct), data: g })), { x: 0, y: 0, w: W, h: H });
  const cells: (Box & { data: Cell; fill: string })[] = [];
  for (const gb of groupBoxes) {
    const g = gb.data;
    // everyone else is one block: its tracked wallets (ranks 11-20) are too small to label, so they are not drawn apart
    const mine = g.key === 'rest' ? [] : ws.filter((w) => w.g === g.key);
    const items: Item<Cell>[] = mine.map((w) => ({ v: w.pct, data: { g: g.key, label: w.tag ?? `#${w.rank}`, pct: w.pct, d15m: w.d15m, title: `${short(w.address)} · ${w.pct.toFixed(2)}%` } }));
    const left = g.pct - mine.reduce((a, b) => a + b.pct, 0);
    if (g.key === 'pool') items.push({ v: g.pct, data: { g: 'pool', label: `pool · ${d.meta.dex ?? ''}`, pct: g.pct, d15m: g.d15m, title: 'the pool' } });
    else if (left > 0.05) {
      const n = g.key === 'rest' ? Math.max(0, holders - ws.filter((w) => w.g !== 'rest').length - 1) : g.key === 'launch' ? Math.max(0, (d.xray.chain?.bundle?.wallets ?? 0) - mine.length) : 0;
      items.push({ v: left, data: { g: g.key, label: g.key === 'rest' ? `${n.toLocaleString('en-US')} wallets` : `${n} more`, pct: left, d15m: null, many: n, title: `${n} wallets, ${left.toFixed(1)}%` } });
    }
    let j = 0;
    for (const c of squarify(items, gb)) {
      const base = C[c.data.g];
      const fill = lines ? base : mix(base, '#ffffff', TINTS[j++ % TINTS.length]);
      cells.push({ ...c, fill });
    }
  }
  return (
    <div>
      <Head title="Who holds" sub="area = share of supply" right="Δ 15m" />
      <div style={{ padding: 12 }}>
        <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Every tracked wallet as a box sized by its share of supply" style={{ display: 'block' }}>
          {cells.map((c, i) => {
            const k = c.data;
            const light = isLight(c.fill);
            const ink = light ? '#0b0e12' : '#e8edf3';
            const big = c.w > 44 && c.h > 36;
            return (
              <g key={i}>
                <rect x={c.x} y={c.y} width={c.w} height={c.h} fill={c.fill}
                  stroke={lines ? shade(c.fill, 0.3) : undefined} strokeWidth={lines ? 0.75 : undefined}><title>{k.title}</title></rect>
                {!big && c.w > 64 && c.h >= 15 && <text x={c.x + 6} y={c.y + c.h / 2 + 3.5} fill={ink} fontSize={10}>{k.label} <tspan fontWeight={700}>{k.pct.toFixed(2)}%</tspan></text>}
                {big && <text x={c.x + 6} y={c.y + 14} fill={ink} fontSize={10} opacity={0.8}>{k.label}</text>}
                {big && <text x={c.x + 6} y={c.y + 28} fill={ink} fontSize={12} fontWeight={700}>{k.pct.toFixed(k.pct >= 10 ? 1 : 2)}%</text>}
                {big && c.h > 44 && k.d15m != null && Math.abs(k.d15m) >= 0.05 && (
                  <text x={c.x + 6} y={c.y + 42} fill={light ? (k.d15m < 0 ? '#a3201a' : '#0b4f8a') : k.d15m < 0 ? '#ff9c87' : '#9fd0ff'} fontSize={10} fontWeight={700}>{sgn(k.d15m, 2)}</text>
                )}
              </g>
            );
          })}
        </svg>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 8, color: 'var(--mute)', fontSize: 10.5 }}>
          {ORDER.map((k) => <span key={k}><span style={{ display: 'inline-block', width: 8, height: 8, background: C[k], marginRight: 5 }} />{LABEL[k]}</span>)}
        </div>
      </div>
    </div>
  );
}

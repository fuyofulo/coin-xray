'use client';

// Wallet treemap for the supply map, with a choice of palette and of thin lines or none between tiles.
// Shown at /lab/supply; the one the owner picks moves into Terminal.

import { Fragment, useRef, useState } from 'react';
import type { CoinMeta } from '@/lib/source';
import type { GroupKey, Xray } from '@/lib/types';

export type Resp = { meta: CoinMeta; xray: Xray };
export type Palette = { name: string; what: string; c: Record<GroupKey, string> };

// round 5: the owner's pick (mix A, no lines) with a coloured dev in place of white
const MIX_A: Record<GroupKey, string> = { pool: '#2b3747', launch: '#f2b33d', top: '#ff5d8f', dev: '#eef2f6', rest: '#2fc4a8' };
export const DEV_OPTIONS: Palette[] = [
  { name: 'dev lime', what: 'A yellow-green, far enough from the teal of everyone else to read as its own group.', c: { ...MIX_A, dev: '#a3e635' } },
  { name: 'dev green', what: 'A true green. Shown so you can judge it next to the teal of everyone else.', c: { ...MIX_A, dev: '#4ade80' } },
  { name: 'dev sky blue', what: 'Not green: a light blue, clear of the teal and the dark pool.', c: { ...MIX_A, dev: '#5ab8ff' } },
  { name: 'dev violet', what: 'Not green: the violet the top 10 used before it turned pink.', c: { ...MIX_A, dev: '#9d7cff' } },
];

export const PALETTES: Palette[] = [
  {
    name: 'your mix A',
    what: 'Original colours with the pink top 10 from "warm risk, cool crowd"; everyone else in the original teal.',
    c: { pool: '#2b3747', launch: '#f2b33d', top: '#ff5d8f', dev: '#eef2f6', rest: '#2fc4a8' },
  },
  {
    name: 'your mix B',
    what: '"Warm risk, cool crowd" (orange launch buyers, pink top 10, yellow dev) with everyone else in the original teal.',
    c: { pool: '#2e3540', launch: '#ff9440', top: '#ff5d8f', dev: '#ffe066', rest: '#2fc4a8' },
  },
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

type Wal = { rank: number; address: string; pct: number; tag: string | null; d5m: number | null; d15m: number | null; g: GroupKey };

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
    rank: h.rank, address: h.address, pct: h.pct, tag: h.tag, d5m: h.d5m, d15m: h.d15m,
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

type Kind = 'wallet' | 'pool' | 'many';
type Cell = { g: GroupKey; kind: Kind; label: string; pct: number; d5m: number | null; d15m: number | null; many?: number; w?: Wal };
type Row = [string, string, ('up' | 'down')?];
type Card = { title: string; sub?: string; rows: Row[]; note?: string; foot?: string };

// no lines: wallets inside one group get lighter tints of the group colour (never darker),
// so neighbours (placed one after another) differ while every tile reads as its group
const TINTS = [0, 0.12, 0.22, 0.06, 0.17];

const pctTxt = (v: number) => `${v.toFixed(v >= 10 ? 1 : 2)}%`;
// a change in share of supply, as a row value with its direction
function chg(v: number | null | undefined): [string, ('up' | 'down')?] {
  if (v == null) return ['not watched yet'];
  if (Math.abs(v) < 0.005) return ['no change'];
  return [`${sgn(v, 2)}%`, v > 0 ? 'up' : 'down'];
}
function ago(ms: number) {
  const m = Math.round(ms / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`;
}
const GROUP_NAME: Record<GroupKey, string> = { pool: 'Liquidity pool', launch: 'Launch buyer', top: 'Top-10 holder', dev: 'Dev wallet', rest: 'Everyone else' };

// what the hover card says about one tile
function cardFor(k: Cell, d: Resp, now: number): Card {
  const x = d.xray, ch = x.chain;
  const grp = x.groups.find((g) => g.key === k.g);
  const foot = grp && k.g !== 'dev' && k.g !== 'pool' && k.g !== 'rest' ? `all ${LABEL[k.g]}: ${pctTxt(grp.pct)}, ${chg(grp.d15m)[0]} in 15 min` : undefined;
  if (k.kind === 'pool') {
    return {
      title: GROUP_NAME.pool, sub: d.meta.dex ?? undefined,
      rows: [['holds', pctTxt(k.pct)], ['last 5 min', ...chg(k.d5m)], ['last 15 min', ...chg(k.d15m)]],
      note: 'Coins waiting to be bought. Falling means buyers are taking coins out of the pool; rising means holders are selling into it.',
    };
  }
  if (k.kind === 'many' && k.g === 'rest') {
    const small = (ch?.top ?? []).filter((h) => h.rank > 10 && !h.tag).sort((a, b) => b.pct - a.pct)[0];
    const rows: Row[] = [['wallets', (k.many ?? 0).toLocaleString('en-US')], ['hold', pctTxt(k.pct)], ['last 5 min', ...chg(k.d5m)], ['last 15 min', ...chg(k.d15m)]];
    if (x.stats.holdersDelta15m != null) rows.push(['new holders, 15 min', sgn(x.stats.holdersDelta15m, 0)]);
    if (small) rows.push(['largest of them', pctTxt(small.pct)]);
    return { title: GROUP_NAME.rest, sub: 'not launch buyers, not top 10, not the dev', rows, note: 'Every other wallet, too small to show one by one.' };
  }
  if (k.kind === 'many') {
    return {
      title: `${k.many} more launch buyers`, rows: [['hold', pctTxt(k.pct)]],
      note: 'Wallets that got the coin in its first seconds, each too small to show apart.', foot,
    };
  }
  const w = k.w!;
  const rows: Row[] = [['holds', pctTxt(w.pct)], ['rank', `#${w.rank} of ${(x.stats.holders ?? 0).toLocaleString('en-US')}`], ['last 5 min', ...chg(w.d5m)], ['last 15 min', ...chg(w.d15m)]];
  if (k.g === 'launch' && ch?.launch.state === 'ready') {
    const lw = ch.launch.launch.wallets.find((l) => l.owner === w.address);
    if (lw) rows.push(['got at launch', pctTxt(lw.boughtPct)], ['still holds', `${Math.round((100 * w.pct) / lw.boughtPct)}% of that`]);
  }
  if (k.g === 'dev' && ch?.dev?.boughtPct) rows.push(['bought at launch', pctTxt(ch.dev.boughtPct)], ['still holds', `${Math.round((100 * w.pct) / ch.dev.boughtPct)}% of that`]);
  if (ch?.biggest?.address === w.address && ch.biggest.dropIfSoldPct != null) rows.push(['price if it sold all', `about −${Math.round(ch.biggest.dropIfSoldPct)}%`, 'down']);
  const mv = ch?.moves.find((m) => m.address === w.address);
  if (mv) rows.push(['last move', `${mv.how} ${Math.abs(mv.deltaPct).toFixed(2)}%, ${ago(now - mv.t)}`, mv.deltaPct < 0 ? 'down' : 'up']);
  const title = w.tag === 'BUNDLE' ? `${GROUP_NAME.launch} (bundle)` : k.g === 'dev' ? GROUP_NAME.dev : GROUP_NAME[k.g];
  return { title, sub: short(w.address), rows, foot };
}

type Hover = { i: number; x: number; y: number; bw: number; bh: number; now: number };
const CARD_W = 272;
// rough card height, to keep it inside the panel
const cardH = (c: Card) => 44 + (c.sub ? 16 : 0) + c.rows.length * 18 + (c.note ? 16 + Math.ceil(c.note.length / 40) * 16 : 0) + (c.foot ? 30 : 0);

export function Treemap({ d, palette = PALETTES[0], lines = true }: { d: Resp; palette?: Palette; lines?: boolean }) {
  const [hov, setHov] = useState<Hover | null>(null);
  const box = useRef<HTMLDivElement>(null);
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
    const items: Item<Cell>[] = mine.map((w) => ({ v: w.pct, data: { g: g.key, kind: 'wallet', label: w.tag ?? `#${w.rank}`, pct: w.pct, d5m: w.d5m, d15m: w.d15m, w } }));
    const left = g.pct - mine.reduce((a, b) => a + b.pct, 0);
    if (g.key === 'pool') items.push({ v: g.pct, data: { g: 'pool', kind: 'pool', label: `pool · ${d.meta.dex ?? ''}`, pct: g.pct, d5m: g.d5m, d15m: g.d15m } });
    else if (left > 0.05) {
      const rest = g.key === 'rest';
      const n = rest ? Math.max(0, holders - ws.filter((w) => w.g !== 'rest').length - 1) : g.key === 'launch' ? Math.max(0, (d.xray.chain?.bundle?.wallets ?? 0) - mine.length) : 0;
      items.push({ v: left, data: { g: g.key, kind: 'many', label: rest ? `${n.toLocaleString('en-US')} wallets` : `${n} more`, pct: left, d5m: rest ? g.d5m : null, d15m: rest ? g.d15m : null, many: n } });
    }
    let j = 0;
    for (const c of squarify(items, gb)) {
      const base = C[c.data.g];
      const fill = lines ? base : mix(base, '#ffffff', TINTS[j++ % TINTS.length]);
      cells.push({ ...c, fill });
    }
  }
  const point = (i: number) => (e: React.PointerEvent) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const x = e.clientX - r.left, y = e.clientY - r.top;
    setHov((h) => ({ i, x, y, bw: r.width, bh: r.height, now: h?.i === i ? h.now : Date.now() }));
  };
  const hc = hov ? cells[hov.i] : null;
  const card = hc && hov ? cardFor(hc.data, d, hov.now) : null;
  return (
    <div>
      <Head title="Who holds" sub="area = share of supply · hover for details" right="Δ 15m" />
      <div ref={box} style={{ padding: 12, position: 'relative' }} onPointerLeave={() => setHov(null)}>
        <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Every tracked wallet as a box sized by its share of supply" style={{ display: 'block' }}>
          {cells.map((c, i) => {
            const k = c.data;
            const light = isLight(c.fill);
            const ink = light ? '#0b0e12' : '#e8edf3';
            const big = c.w > 44 && c.h > 36;
            return (
              <g key={i} onPointerMove={point(i)} onPointerDown={point(i)} style={{ cursor: 'default' }}>
                <rect x={c.x} y={c.y} width={c.w} height={c.h} fill={c.fill}
                  stroke={lines ? shade(c.fill, 0.3) : undefined} strokeWidth={lines ? 0.75 : undefined} />
                {!big && c.w > 64 && c.h >= 15 && <text x={c.x + 6} y={c.y + c.h / 2 + 3.5} fill={ink} fontSize={10}>{k.label} <tspan fontWeight={700}>{k.pct.toFixed(2)}%</tspan></text>}
                {big && <text x={c.x + 6} y={c.y + 14} fill={ink} fontSize={10} opacity={0.8}>{k.label}</text>}
                {big && <text x={c.x + 6} y={c.y + 28} fill={ink} fontSize={12} fontWeight={700}>{pctTxt(k.pct)}</text>}
                {big && c.h > 44 && k.d15m != null && Math.abs(k.d15m) >= 0.05 && (
                  <text x={c.x + 6} y={c.y + 42} fill={light ? (k.d15m < 0 ? '#a3201a' : '#0b4f8a') : k.d15m < 0 ? '#ff9c87' : '#9fd0ff'} fontSize={10} fontWeight={700}>{sgn(k.d15m, 2)}</text>
                )}
              </g>
            );
          })}
          {hc && <rect x={hc.x + 0.75} y={hc.y + 0.75} width={Math.max(0, hc.w - 1.5)} height={Math.max(0, hc.h - 1.5)} fill="none" stroke="#ffffff" strokeWidth={1.5} pointerEvents="none" />}
        </svg>
        {card && hov && hc && (
          <div style={{
            position: 'absolute', pointerEvents: 'none', zIndex: 5, width: CARD_W,
            left: Math.max(4, Math.min(hov.x > hov.bw / 2 ? hov.x - 18 - CARD_W : hov.x + 18, hov.bw - CARD_W - 4)),
            top: Math.max(4, Math.min(hov.y - cardH(card) / 2, hov.bh - cardH(card) - 4)),
            background: '#11161d', border: '1px solid #2a3340', boxShadow: '0 6px 20px rgba(0,0,0,.45)', padding: '9px 11px', fontSize: 11, color: 'var(--text)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 9, height: 9, background: C[hc.data.g], flex: 'none' }} />
              <b style={{ color: 'var(--bright)', fontWeight: 600 }}>{card.title}</b>
            </div>
            {card.sub && <div style={{ color: 'var(--mute)', marginTop: 2, marginLeft: 15 }}>{card.sub}</div>}
            <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 12, rowGap: 3, marginTop: 8, fontVariantNumeric: 'tabular-nums' }}>
              {card.rows.map(([l, v, tone]) => (
                <Fragment key={l}>
                  <span style={{ color: 'var(--mute)' }}>{l}</span>
                  <span style={{ textAlign: 'right', whiteSpace: 'nowrap', color: tone === 'up' ? '#3da5ff' : tone === 'down' ? '#ff6b4a' : 'var(--bright)' }}>{v}</span>
                </Fragment>
              ))}
            </div>
            {card.note && <div style={{ color: 'var(--mute)', marginTop: 8, lineHeight: 1.45 }}>{card.note}</div>}
            {card.foot && <div style={{ color: 'var(--mute)', marginTop: 8, paddingTop: 6, borderTop: '1px solid #222a35' }}>{card.foot}</div>}
          </div>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 8, color: 'var(--mute)', fontSize: 10.5 }}>
          {ORDER.map((k) => <span key={k}><span style={{ display: 'inline-block', width: 8, height: 8, background: C[k], marginRight: 5 }} />{LABEL[k]}</span>)}
        </div>
      </div>
    </div>
  );
}

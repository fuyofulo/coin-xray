'use client';

// The price chart: market cap per minute as a white line, and where big wallets bought or sold.
// Plain SVG, no library. Over a minute a group moved, the line and that minute's volume bar take the
// group's colour (the supply map's colours); the hover box says who moved, how much, bought or sold.

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { BuyMark, GroupKey, Mark, Minute, Trader } from '@/lib/types';
import { LOCKED } from './SupplyOptions';
import x from './x.module.css';

export type SkinKey = 'ink' | 'navy' | 'graphite' | 'paper';

type Skin = { name: string; bg: string; head: string; line: string; grid: string; axis: string; text: string; bright: string; price: string; buy: string; sell: string; tip: string; onChip: string };
export const SKINS: Record<SkinKey, Skin> = {
  ink: { name: 'ink black', bg: '#06080a', head: '#06080a', line: '#161a1f', grid: '#11151a', axis: '#5d6672', text: '#c3cad3', bright: '#f2f5f8', price: '#eef1f4', buy: '#3da5ff', sell: '#ff6b4a', tip: '#0f1318', onChip: '#0a0c0f' },
  navy: { name: 'deep navy', bg: '#0a1226', head: '#0c1530', line: '#1a2546', grid: '#142042', axis: '#6a7899', text: '#c5d0e8', bright: '#eef3ff', price: '#dfe8ff', buy: '#4fb0ff', sell: '#ff7657', tip: '#101b38', onChip: '#0a1226' },
  graphite: { name: 'warm graphite', bg: '#151412', head: '#1a1916', line: '#2a2824', grid: '#22201d', axis: '#7d766d', text: '#d4cdc3', bright: '#f7f2ea', price: '#efe7da', buy: '#5aa9e6', sell: '#f07050', tip: '#1e1c19', onChip: '#151412' },
  paper: { name: 'paper', bg: '#f6f5f1', head: '#efede7', line: '#dedbd2', grid: '#e7e4dc', axis: '#8b877d', text: '#47443d', bright: '#16150f', price: '#1d1c17', buy: '#1f73d1', sell: '#d8452a', tip: '#ffffff', onChip: '#16150f' },
};

const COL = LOCKED.c;
// who, in the words a chip or a label uses; 'rest' here is one wallet outside the insider groups
const WHO: Record<GroupKey, string> = { pool: 'pool', launch: 'launch buyers', top: 'top 10', dev: 'dev', rest: 'big wallet' };
const LEGEND: GroupKey[] = ['launch', 'top', 'dev', 'rest'];

const L = 10, R = 70;
const PH = 236;
const VH = 26;
const AX = 22;

const usd = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `$${(v / 1e3).toFixed(a >= 1e5 ? 0 : 1)}k`;
  if (a >= 1e3) return `$${(v / 1e3).toFixed(1)}k`;
  return `$${v.toFixed(0)}`;
};
const hm = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
const pc = (v: number) => `${v.toFixed(v >= 10 ? 1 : v >= 1 ? 1 : 2)}%`;

function ticks(lo: number, hi: number, n: number) {
  const raw = (hi - lo || 1) / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const f = raw / mag;
  const s = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
  const out: number[] = [];
  for (let v = Math.ceil(lo / s) * s; v <= hi + 1e-9; v += s) out.push(v);
  return out;
}
const linePath = (xs: number[], ys: number[]) => xs.map((v, i) => `${i ? 'L' : 'M'}${v},${ys[i]}`).join('');

type Ev = { i: number; side: 'buy' | 'sell'; g: GroupKey; pct: number };

// every big move: per minute, per side, per group
function moves(marks: Mark[], buyMarks: BuyMark[], n: number) {
  const raw: Ev[] = [];
  const add = (i: number, side: 'buy' | 'sell', list: Trader[]) => {
    if (i < 0 || i >= n) return;
    const by = new Map<GroupKey, Ev>();
    for (const t of list) {
      const e = by.get(t.group) ?? { i, side, g: t.group, pct: 0 };
      e.pct += t.pct;
      by.set(t.group, e);
    }
    raw.push(...by.values());
  };
  for (const m of marks) add(m.minute, 'sell', m.sells);
  for (const m of buyMarks) add(m.minute, 'buy', m.buys);
  return raw.sort((a, b) => a.i - b.i);
}

// a burst: big moves on one side no more than 2 minutes apart, summed per group
type Burst = { side: 'buy' | 'sell'; i0: number; i1: number; tot: number; peak: number; peakPct: number; by: Map<GroupKey, number> };
function burstsOf(raw: Ev[]): Burst[] {
  const bursts: Burst[] = [];
  for (const e of [...raw].sort((a, b) => a.i - b.i)) {
    let b = [...bursts].reverse().find((o) => o.side === e.side && e.i - o.i1 <= 2);
    if (!b) { b = { side: e.side, i0: e.i, i1: e.i, tot: 0, peak: e.i, peakPct: 0, by: new Map() }; bursts.push(b); }
    b.i1 = e.i; b.tot += e.pct;
    b.by.set(e.g, (b.by.get(e.g) ?? 0) + e.pct);
    if (e.pct > b.peakPct) { b.peakPct = e.pct; b.peak = e.i; }
  }
  return bursts;
}
const gapTo = (b: Burst, i: number) => (i < b.i0 ? b.i0 - i : i > b.i1 ? i - b.i1 : 0);

type Props = { minutes: Minute[]; marks: Mark[]; buyMarks: BuyMark[]; ath: number | null; skin?: SkinKey; title?: string };

export function PriceChart({ minutes, marks, buyMarks, ath, skin = 'graphite', title = 'MCAP' }: Props) {
  const S = SKINS[skin];
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(880);
  const [hover, setHover] = useState<number | null>(null);
  const uid = useId().replace(/:/g, '');

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(320, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = minutes.length;
  const raw = moves(marks, buyMarks, n);
  const bursts = burstsOf(raw);

  const priceTop = 14;
  const volTop = priceTop + PH + 6;
  const axTop = volTop + VH + 4;
  const H = axTop + AX;
  const plotW = w - L - R;

  if (!n) {
    return <div ref={wrap} style={{ background: S.bg, color: S.axis, padding: 14, fontSize: 11 }}>No trades yet.</div>;
  }

  const bw = plotW / n;
  const xi = (i: number) => L + (i + 0.5) * bw;
  const xs = minutes.map((_, i) => xi(i));

  let lo = Infinity, hi = -Infinity;
  for (const m of minutes) { if (m.mcap < lo) lo = m.mcap; if (m.mcap > hi) hi = m.mcap; }
  const showAth = ath != null && ath > 0 && ath <= hi * 1.25;
  if (showAth && ath! > hi) hi = ath!;
  const span = hi - lo || hi * 0.1 || 1;
  lo = Math.max(0, lo - span * 0.08);
  hi = hi + span * 0.08;
  const py = (v: number) => priceTop + PH - ((v - lo) / (hi - lo)) * PH;
  const pTicks = ticks(lo, hi, 4);
  const closes = minutes.map((m) => py(m.mcap));
  const last = minutes[n - 1];

  const vMax = Math.max(1, ...minutes.map((m) => m.buyUsd + m.sellUsd));
  const barW = Math.max(1, Math.min(6, bw * 0.62));

  const MIN = 60_000;
  const every = [15, 30, 60, 120].find((k) => (k * plotW) / n >= 70) ?? 240;
  const tIdx: number[] = [];
  minutes.forEach((m, i) => { if (Math.round(m.t / MIN) % every === 0) tIdx.push(i); });

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * w;
    setHover(Math.max(0, Math.min(n - 1, Math.floor((px - L) / bw))));
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    setHover((h) => Math.max(0, Math.min(n - 1, (h ?? n - 1) + (e.key === 'ArrowLeft' ? -1 : 1))));
  };

  const halo = { stroke: S.bg, strokeWidth: 3.5, paintOrder: 'stroke' as const, strokeLinejoin: 'round' as const };
  const sideCol = (s: 'buy' | 'sell') => (s === 'sell' ? S.sell : S.buy);

  // over a minute a group moved, the line takes that group's colour; several groups sit side by side
  const full = linePath(xs, closes);
  const byMin = new Map<number, GroupKey[]>();
  for (const e of raw) { const gs = byMin.get(e.i) ?? []; if (!gs.includes(e.g)) gs.push(e.g); byMin.set(e.i, gs); }
  const bands: { k: string; x0: number; x1: number; col: string }[] = [];
  for (const [i, gs] of byMin) {
    gs.sort((a, b) => LEGEND.indexOf(a) - LEGEND.indexOf(b));
    const pw = Math.max(bw / gs.length, 3);
    let x0 = xi(i) - bw / 2 - (pw * gs.length) / 2;
    gs.forEach((g) => { bands.push({ k: `${i}${g}`, x0, x1: x0 + pw, col: COL[g] }); x0 += pw; });
  }

  const h = hover;
  const hmn = h != null ? minutes[h] : null;
  const tipLeft = h != null && xi(h) > w / 2;
  // the hover box names who moved in the burst(s) nearest the pointer, within 2 minutes
  const boxBursts = (() => {
    if (h == null) return [];
    const near = bursts.filter((b) => gapTo(b, h) <= 2);
    const best = Math.min(...near.map((b) => gapTo(b, h)));
    return near.filter((b) => gapTo(b, h) === best).sort((a, b) => b.tot - a.tot);
  })();
  const shown = n >= 60 ? `${Math.round(n / 60)}h` : `${n}m`;

  return (
    <section style={{ background: S.bg, border: `1px solid ${S.line}`, color: S.text }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, padding: '8px 12px', background: S.head, borderBottom: `1px solid ${S.line}`, fontSize: 10.5, letterSpacing: '.12em', textTransform: 'uppercase', fontWeight: 600, color: S.axis }}>
        <b style={{ color: S.bright }}>{title}</b><span>1m · last {shown}</span>
        <span style={{ marginLeft: 'auto', display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
          {LEGEND.map((g) => (
            <span key={g} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span style={{ width: 9, height: 9, background: COL[g], display: 'inline-block', borderRadius: 2 }} />{WHO[g]}
            </span>
          ))}
        </span>
      </div>
      <div ref={wrap} className={x.chart} tabIndex={0} onKeyDown={onKey} onBlur={() => setHover(null)}
        role="img" aria-label={`Market cap per minute, ${usd(minutes[0].mcap)} to ${usd(last.mcap)}, with ${bursts.length} big buys and sales marked`}>
        <svg width={w} height={H} viewBox={`0 0 ${w} ${H}`} style={{ display: 'block' }}
          onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
          {pTicks.map((v) => (
            <g key={v}>
              <line x1={L} x2={w - R} y1={py(v)} y2={py(v)} stroke={S.grid} />
              {Math.abs(py(v) - closes[n - 1]) > 14 && py(v) < priceTop + PH - 8 && <text x={w - R + 8} y={py(v) + 3.5} fill={S.axis} fontSize={10}>{usd(v)}</text>}
            </g>
          ))}
          {showAth && (
            <g>
              <line x1={L} x2={w - R} y1={py(ath!)} y2={py(ath!)} stroke={S.axis} strokeOpacity={0.7} strokeDasharray="2 4" />
              <text x={L + 4} y={py(ath!) - 5} fill={S.axis} fontSize={9.5} {...halo}>ath {usd(ath!)}</text>
            </g>
          )}

          <defs>
            {bands.map((b) => <clipPath key={b.k} id={`${uid}q${b.k}`}><rect x={b.x0} y={priceTop - 30} width={b.x1 - b.x0} height={PH + 60} /></clipPath>)}
          </defs>
          <path d={full} fill="none" stroke={S.price} strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
          {bands.map((b) => <path key={b.k} d={full} clipPath={`url(#${uid}q${b.k})`} fill="none" stroke={b.col} strokeWidth={1.75} strokeLinejoin="round" />)}

          <g>
            <line x1={xs[n - 1]} x2={w - R} y1={closes[n - 1]} y2={closes[n - 1]} stroke={S.price} strokeOpacity={0.35} strokeDasharray="1 3" />
            <rect x={w - R + 2} y={closes[n - 1] - 9} width={R - 4} height={18} rx={3} fill={S.price} />
            <text x={w - R + 8} y={closes[n - 1] + 4} fill={S.bg} fontSize={10.5} fontWeight={700}>{usd(last.mcap)}</text>
          </g>

          {/* volume: buys and sales; a minute a big wallet moved is split by who moved, in their colours */}
          {minutes.map((m, i) => {
            const b = (m.buyUsd / vMax) * VH, s = (m.sellUsd / vMax) * VH;
            if (b + s < 0.5) return null;
            const base = volTop + VH;
            const evs = raw.filter((e) => e.i === i).sort((p, q) => LEGEND.indexOf(p.g) - LEGEND.indexOf(q.g));
            if (evs.length) {
              const tot = evs.reduce((a, e) => a + e.pct, 0);
              let y = base - b - s;
              return (
                <g key={m.t}>
                  {evs.map((e, j) => { const hh = ((b + s) * e.pct) / tot; const r = <rect key={j} x={xi(i) - barW / 2} y={y} width={barW} height={hh} fill={COL[e.g]} />; y += hh; return r; })}
                </g>
              );
            }
            return (
              <g key={m.t}>
                <rect x={xi(i) - barW / 2} y={base - b} width={barW} height={b} fill={S.buy} opacity={0.45} />
                <rect x={xi(i) - barW / 2} y={base - b - s} width={barW} height={s} fill={S.sell} opacity={0.45} />
              </g>
            );
          })}
          <text x={w - R + 8} y={volTop + 10} fill={S.axis} fontSize={9.5}>vol</text>

          {tIdx.map((i) => <text key={i} x={Math.max(L + 16, xi(i))} y={axTop + 14} fill={S.axis} fontSize={10} textAnchor="middle">{hm(minutes[i].t)}</text>)}

          {h != null && (
            <g pointerEvents="none">
              <line x1={xi(h)} x2={xi(h)} y1={priceTop} y2={axTop} stroke={S.axis} strokeOpacity={0.8} />
              <circle cx={xi(h)} cy={closes[h]} r={4} fill={S.price} stroke={S.bg} strokeWidth={2} />
              <rect x={xi(h) - 22} y={axTop + 2} width={44} height={16} rx={3} fill={S.line} />
              <text x={Math.min(w - R - 16, Math.max(L + 16, xi(h)))} y={axTop + 14} fill={S.bright} fontSize={10} textAnchor="middle">{hm(minutes[h].t)}</text>
            </g>
          )}
        </svg>

        {hmn && h != null && (
          <div className={x.tip} style={{ left: tipLeft ? undefined : xi(h) + 14, right: tipLeft ? w - xi(h) + 14 : undefined, top: priceTop + 4, background: S.tip, borderColor: S.line, color: S.text, boxShadow: skin === 'paper' ? '0 6px 20px rgba(0,0,0,.12)' : undefined }}>
            <div className={x.tipHead} style={{ color: S.axis }}><span>{hm(hmn.t)}</span><b style={{ color: S.bright }}>{usd(hmn.mcap)}</b></div>
            <div className={x.tipRow}><span style={{ color: S.axis }}>bought / sold</span><span><span style={{ color: S.buy }}>{usd(hmn.buyUsd)}</span> / <span style={{ color: S.sell }}>{usd(hmn.sellUsd)}</span></span></div>
            {boxBursts.map((b) => {
              const verb = b.side === 'sell' ? 'sold' : 'bought';
              return (
                <div key={`${b.i0}${b.side}`} className={x.tipGroup} style={{ borderColor: S.line }}>
                  <div className={x.tipRow}>
                    <span style={{ color: S.axis }}>{b.i1 > b.i0 ? `${hm(minutes[b.i0].t)}–${hm(minutes[b.i1].t)}` : hm(minutes[b.i0].t)}</span>
                    <span style={{ color: sideCol(b.side), fontWeight: 700 }}>{verb} {pc(b.tot)}</span>
                  </div>
                  {[...b.by].sort((p, q) => q[1] - p[1]).map(([g, p]) => (
                    <div key={g} className={x.tipRow}>
                      <span style={{ color: S.bright }}><i style={{ background: COL[g], width: 8, height: 8, borderRadius: 2 }} />{WHO[g]} {verb}</span>
                      <span style={{ color: sideCol(b.side), fontWeight: 700 }}>{pc(p)}</span>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

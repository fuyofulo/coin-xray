'use client';

// The price chart on its own: market cap per minute, and where a big wallet bought or sold.
// Plain SVG, no library, no fill under the line. Four ways to mark a big move (look) and a set of
// surfaces (skin), so the owner can pick both. Who moved wears the supply map's colours; whether
// they bought or sold is said by shape and words, never by colour alone.

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { BuyMark, GroupKey, Mark, Minute, Trader } from '@/lib/types';
import { LOCKED } from './SupplyOptions';
import x from './x.module.css';
import { fitStems, type Box } from '@/lib/stemLayout';

export type PriceLook = 'stems' | 'tape' | 'flags' | 'line' | 'paint' | 'lanes' | 'whovol' | 'badges' | 'pills' | 'pillsHover' | 'whobox';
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
const LETTER: Record<GroupKey, string> = { pool: 'P', launch: 'L', top: 'T', dev: 'D', rest: 'W' };

const L = 10, R = 70;
const PH = 236;
const VH = 26;
const TAPE = 104;
const LANE = 24; // one row per group in the lanes look
const WV = 76; // the who-volume strip
const AX = 22;
const CW = 6.1; // px per character at 10px in the page's monospace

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
const short = (w: string) => `${w.slice(0, 4)}…${w.slice(-4)}`;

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

// one big move: a group buying or selling, merged across neighbouring minutes
type Ev = { i: number; i1: number; side: 'buy' | 'sell'; g: GroupKey; pct: number; who: string[] };

function moves(marks: Mark[], buyMarks: BuyMark[], n: number) {
  const raw: Ev[] = [];
  const add = (i: number, side: 'buy' | 'sell', list: Trader[]) => {
    if (i < 0 || i >= n) return;
    const by = new Map<GroupKey, Ev>();
    for (const t of list) {
      const e = by.get(t.group) ?? { i, i1: i, side, g: t.group, pct: 0, who: [] };
      e.pct += t.pct;
      e.who.push(t.tag ?? short(t.wallet));
      by.set(t.group, e);
    }
    raw.push(...by.values());
  };
  for (const m of marks) add(m.minute, 'sell', m.sells);
  for (const m of buyMarks) add(m.minute, 'buy', m.buys);
  raw.sort((a, b) => a.i - b.i);
  const merged: Ev[] = [];
  for (const e of raw) {
    let hit: Ev | undefined;
    for (let k = merged.length - 1; k >= 0; k--) {
      const o = merged[k];
      if (e.i - o.i1 > 2) break;
      if (o.side === e.side && o.g === e.g) { hit = o; break; }
    }
    if (hit) { hit.pct += e.pct; hit.who.push(...e.who); hit.i1 = e.i; }
    else merged.push({ ...e, who: [...e.who] });
  }
  return { raw, merged };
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

// greedy label placement: biggest move first, skip a label that would overlap one already placed
const hits = (a: Box, b: Box) => a.x0 < b.x1 + 4 && b.x0 < a.x1 + 4 && a.y0 < b.y1 + 2 && b.y0 < a.y1 + 2;

type Props = { minutes: Minute[]; marks: Mark[]; buyMarks: BuyMark[]; ath: number | null; look: PriceLook; skin: SkinKey; title?: string };

export function PriceChart({ minutes, marks, buyMarks, ath, look, skin, title = 'MCAP' }: Props) {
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
  const { raw, merged } = moves(marks, buyMarks, n);

  // flags need rows of chips above the price
  const CHIP_H = 16, ROW = 20;
  const bw0 = (w - L - R) / Math.max(1, n);
  const chipRows: { e: Ev; x0: number; x1: number; row: number }[] = [];
  if (look === 'flags') {
    const ends: number[] = [];
    for (const e of merged) {
      const text = `${WHO[e.g]} ${e.side === 'sell' ? 'sold' : 'bought'} ${pc(e.pct)}`;
      const cw = text.length * CW * 0.92 + 14;
      const cx = L + (e.i + 0.5) * bw0;
      const x0 = Math.min(cx - 7, w - R - cw), x1 = x0 + cw;
      let row = ends.findIndex((end) => end + 6 < x0);
      if (row < 0) { if (ends.length >= 3) continue; row = ends.length; ends.push(x1); } else ends[row] = x1;
      chipRows.push({ e, x0, x1, row });
    }
  }
  const nRows = look === 'flags' ? Math.max(1, ...chipRows.map((c) => c.row + 1)) : 0;
  const TOP = look === 'flags' ? 10 + nRows * ROW + 6 : 14;
  const priceTop = TOP;
  const lowTop = priceTop + PH + 6; // volume strip, or the big-wallet tape
  const lowH = look === 'tape' ? TAPE : look === 'lanes' ? LEGEND.length * LANE + 8 + VH : look === 'whovol' ? WV : VH;
  const volTop = look === 'lanes' ? lowTop + LEGEND.length * LANE + 8 : lowTop;
  const axTop = lowTop + lowH + 4;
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
  const lo0 = lo, hi0 = hi;
  const scale = (pad: { lo: number; hi: number }) => {
    const a = Math.max(0, lo0 - span * pad.lo), b = hi0 + span * pad.hi;
    return (v: number) => priceTop + PH - ((v - a) / (b - a)) * PH;
  };
  const pyFor = (pad: { lo: number; hi: number }) => {
    const f = scale(pad);
    return { f, closes: minutes.map((m) => f(m.mcap)) };
  };
  const athW = (t: string) => t.length * 5.8;
  // stems: lay out every stem so nothing overlaps, widening the price scale if they need room
  const stemFit = look === 'stems' ? fitStems((pad) => {
    const { f, closes: ys } = pyFor(pad);
    const obstacles: Box[] = [{ x0: w - R + 2, x1: w, y0: ys[n - 1] - 9, y1: ys[n - 1] + 9 }];
    if (showAth) obstacles.push({ x0: L + 4, x1: L + 4 + athW(`ath ${usd(ath!)}`), y0: f(ath!) - 14, y1: f(ath!) - 1 });
    return {
      evs: merged.map((e) => ({ i: e.i, x: xi(e.i), y: ys[e.i], side: e.side, g: e.g, pct: e.pct })),
      o: {
        left: L + 2, right: w - R - 4, top: priceTop, bottom: priceTop + PH, xs, ys, obstacles,
        lineW: (l, side, multi) => `${WHO[l.g as GroupKey]} ${side === 'sell' ? '−' : '+'}${pc(l.pct)}`.length * CW + (multi ? 11 : 0),
        moreW: (l, side) => `others ${side === 'sell' ? '−' : '+'}${pc(l.pct)}`.length * CW + 11,
        shortW: (pct) => `−${pc(pct)}`.length * CW,
        compactW: (ls) => ls.reduce((s, l) => s + 7 + `−${pc(l.pct)}`.length * CW + 8, 0) - 8,
      },
    };
  }) : null;
  const pad = stemFit?.pad ?? (look === 'badges' || look === 'pills' || look === 'pillsHover' ? { lo: 0.3, hi: 0.2 } : { lo: 0.08, hi: 0.08 });
  lo = Math.max(0, lo0 - span * pad.lo);
  hi = hi0 + span * pad.hi;
  const py = scale(pad);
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
  const placed: Box[] = [{ x0: w - R, x1: w, y0: closes[n - 1] - 10, y1: closes[n - 1] + 10 }];
  const byBig = [...merged].sort((a, b) => b.pct - a.pct);

  // ---- the marks, by look
  let marksLayer: ReactNode = null;
  let priceLine: ReactNode = <path d={linePath(xs, closes)} fill="none" stroke={S.price} strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />;

  if (look === 'stems' && stemFit) {
    // a stem from the price: down = sold, up = bought; laid out by lib/stemLayout so nothing overlaps
    const sign = (sd: 'buy' | 'sell') => (sd === 'sell' ? '−' : '+');
    marksLayer = (
      <g>
        {stemFit.stems.map((st) => (
          <line key={`s${st.i}${st.side}`} x1={st.x} x2={st.x} y1={st.y0} y2={st.y1} stroke={COL[st.g as GroupKey]} strokeWidth={2} strokeLinecap="round" />
        ))}
        {stemFit.stems.map((st) => {
          const multi = st.lines.length + (st.more ? 1 : 0) > 1;
          const rows = [...st.lines.map((l) => ({ ...l, name: WHO[l.g as GroupKey], col: COL[l.g as GroupKey] })), ...(st.more ? [{ ...st.more, name: 'others', col: S.axis }] : [])];
          const lb = st.label;
          return (
            <g key={`h${st.i}${st.side}`}>
              {/* the head: one colour, or for a stem several groups made, a band per group sized by its share */}
              <rect x={st.x - 4.5} y={st.y1 - 4.5} width={9} height={9} rx={st.side === 'sell' ? 1.5 : 4.5} fill={COL[st.g as GroupKey]} stroke={S.bg} strokeWidth={2} />
              {multi && (() => {
                const id = `${uid}h${st.i}${st.side}`;
                let y = st.y1 - 4.5;
                return (
                  <g clipPath={`url(#${id})`}>
                    <clipPath id={id}><rect x={st.x - 4.5} y={st.y1 - 4.5} width={9} height={9} rx={st.side === 'sell' ? 1.5 : 4.5} /></clipPath>
                    {rows.map((r, j) => { const h = (9 * r.pct) / st.pct; const el = <rect key={j} x={st.x - 4.5} y={y} width={9} height={h} fill={r.col} />; y += h; return el; })}
                  </g>
                );
              })()}
              {lb && st.short && (
                <text x={st.right ? lb.x0 : lb.x1} y={lb.y0 + 9.5} textAnchor={st.right ? 'start' : 'end'} fontSize={10} fontWeight={700} fill={sideCol(st.side)} {...halo}>{sign(st.side)}{pc(st.pct)}</text>
              )}
              {lb && !st.short && !st.compact && !multi && (
                <text x={st.right ? lb.x0 : lb.x1} y={lb.y0 + 9.5} textAnchor={st.right ? 'start' : 'end'} fontSize={10} fill={S.text} {...halo}>
                  {rows[0].name} <tspan fill={sideCol(st.side)} fontWeight={700}>{sign(st.side)}{pc(rows[0].pct)}</tspan>
                </text>
              )}
              {lb && st.compact && (() => {
                let cx = lb.x0;
                return rows.map((r, j) => {
                  const t = `${sign(st.side)}${pc(r.pct)}`;
                  const el = (
                    <g key={j}>
                      <rect x={cx} y={lb.y0 + 1.5} width={3} height={9} rx={1} fill={r.col} />
                      <text x={cx + 7} y={lb.y0 + 9.5} fontSize={10} fontWeight={700} fill={sideCol(st.side)} {...halo}>{t}</text>
                    </g>
                  );
                  cx += 7 + t.length * CW + 8;
                  return el;
                });
              })()}
              {lb && !st.short && !st.compact && multi && rows.map((r, j) => (
                <g key={j}>
                  <rect x={lb.x0 + 2} y={lb.y0 + j * 12 + 1.5} width={3} height={9} rx={1} fill={r.col} />
                  <text x={lb.x0 + 11} y={lb.y0 + j * 12 + 9.5} fontSize={10} fill={S.text} {...halo}>
                    {r.name} <tspan fill={sideCol(st.side)} fontWeight={700}>{sign(st.side)}{pc(r.pct)}</tspan>
                  </text>
                </g>
              ))}
            </g>
          );
        })}
      </g>
    );
  } else if (look === 'flags') {
    // a chip per move above the chart, a hairline down to the price where it happened
    marksLayer = (
      <g>
        {chipRows.map(({ e, x0, x1, row }) => {
          const cx = xi(e.i), y = 10 + row * ROW;
          const sold = e.side === 'sell';
          return (
            <g key={`f${e.i}${e.g}${e.side}`}>
              <line x1={cx} x2={cx} y1={y + CHIP_H} y2={closes[e.i] - 3} stroke={COL[e.g]} strokeOpacity={0.6} strokeWidth={1} />
              <rect x={x0} y={y} width={x1 - x0} height={CHIP_H} rx={3} fill={sold ? COL[e.g] : S.bg} stroke={COL[e.g]} strokeWidth={1.25} />
              <text x={x0 + 7} y={y + 11.5} fontSize={9.5} fontWeight={700} letterSpacing=".02em" fill={sold ? S.onChip : S.bright}>
                {WHO[e.g].toUpperCase()} {sold ? 'SOLD' : 'BOUGHT'} {pc(e.pct)}
              </text>
            </g>
          );
        })}
      </g>
    );
  } else if (look === 'line') {
    // no markers: the line itself turns sell-red / buy-blue over the minutes a big wallet moved,
    // with a caption naming who
    const segs = merged.map((e) => {
      const a = Math.max(0, e.i - 1), b = e.i1;
      return { e, d: linePath(xs.slice(a, b + 1), closes.slice(a, b + 1)) };
    });
    const caps = byBig.map((e) => {
      const x0 = xi(e.i);
      const y = e.side === 'sell' ? Math.max(...closes.slice(Math.max(0, e.i - 1), e.i1 + 1)) + 16 : Math.min(...closes.slice(Math.max(0, e.i - 1), e.i1 + 1)) - 9;
      const label = `${WHO[e.g]} ${e.side === 'sell' ? 'sold' : 'bought'} ${pc(e.pct)}`;
      const lw = label.length * CW + 12;
      const box: Box = { x0: x0 - lw / 2, x1: x0 + lw / 2, y0: y - 9, y1: y + 3 };
      if (box.x1 > w - R) { box.x0 -= box.x1 - (w - R); box.x1 = w - R; }
      const show = !placed.some((b) => hits(b, box));
      if (show) placed.push(box);
      return { e, box, y, label, show };
    });
    priceLine = (
      <g>
        <path d={linePath(xs, closes)} fill="none" stroke={S.price} strokeOpacity={0.8} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
        {segs.map(({ e, d }) => <path key={`g${e.i}${e.g}${e.side}`} d={d} fill="none" stroke={sideCol(e.side)} strokeWidth={3.25} strokeLinejoin="round" strokeLinecap="round" />)}
      </g>
    );
    marksLayer = (
      <g>
        {caps.filter((c) => c.show).map(({ e, box, y, label }) => (
          <g key={`c${e.i}${e.g}${e.side}`}>
            <rect x={box.x0} y={y - 7} width={7} height={7} rx={1.5} fill={COL[e.g]} />
            <text x={box.x0 + 11} y={y} fontSize={10} fill={S.text} {...halo}>{label}</text>
          </g>
        ))}
      </g>
    );
  }

  if (look === 'paint') {
    // the line itself turns colour where big wallets moved: over that minute it is drawn thick in the
    // group's colour; several groups in one minute sit side by side along the line, sales first
    const full = linePath(xs, closes);
    const TH = 4.5;
    const byMin = new Map<number, Ev[]>();
    for (const e of raw) byMin.set(e.i, [...(byMin.get(e.i) ?? []), e]);
    const bands: { k: string; x0: number; x1: number; col: string }[] = [];
    const depth = new Map<string, number>();
    for (const [i, evs] of byMin) {
      evs.sort((a, b) => (a.side === b.side ? LEGEND.indexOf(a.g) - LEGEND.indexOf(b.g) : a.side === 'sell' ? -1 : 1));
      const pw = Math.max(bw / evs.length, 4);
      let x0 = xi(i) - bw / 2 - (pw * evs.length) / 2;
      evs.forEach((e, j) => { bands.push({ k: `${i}_${j}`, x0, x1: x0 + pw, col: COL[e.g] }); x0 += pw; });
      depth.set(`${i}_sell`, 4); depth.set(`${i}_buy`, 4);
    }
    // bursts: moves on one side no more than 2 minutes apart; the biggest get their total %
    const sorted = [...raw].sort((a, b) => a.i - b.i);
    const bursts: { side: 'buy' | 'sell'; i0: number; i1: number; pct: number }[] = [];
    for (const e of sorted) {
      const b = [...bursts].reverse().find((o) => o.side === e.side && e.i - o.i1 <= 2);
      if (b) { b.i1 = e.i; b.pct += e.pct; } else bursts.push({ side: e.side, i0: e.i, i1: e.i, pct: e.pct });
    }
    const tags = [...bursts].sort((a, b) => b.pct - a.pct).slice(0, 6).map((b) => {
      const span = closes.slice(Math.max(0, b.i0 - 1), b.i1 + 1);
      let d = 0;
      for (let i = b.i0; i <= b.i1; i++) d = Math.max(d, depth.get(`${i}_${b.side}`) ?? 0);
      const cx = (xi(b.i0) + xi(b.i1)) / 2;
      const y = b.side === 'sell' ? Math.max(...span) + d + 12 : Math.min(...span) - d - 5;
      const label = `${b.side === 'sell' ? '−' : '+'}${pc(b.pct)}`;
      const lw = label.length * CW;
      const box: Box = { x0: cx - lw / 2, x1: cx + lw / 2, y0: y - 9, y1: y + 2 };
      if (box.x1 > w - R - 2) { box.x0 -= box.x1 - (w - R - 2); box.x1 = w - R - 2; }
      if (box.x0 < L + 2) { box.x1 += L + 2 - box.x0; box.x0 = L + 2; }
      const show = !placed.some((o) => hits(o, box));
      if (show) placed.push(box);
      return { b, box, y, label, show };
    });
    priceLine = (
      <g>
        <defs>
          {bands.map((b) => <clipPath key={b.k} id={`${uid}p${b.k}`}><rect x={b.x0} y={priceTop - 30} width={b.x1 - b.x0} height={PH + 60} /></clipPath>)}
        </defs>
        <path d={full} fill="none" stroke={S.price} strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
        {bands.map((b) => <path key={b.k} d={full} clipPath={`url(#${uid}p${b.k})`} fill="none" stroke={b.col} strokeWidth={TH} strokeLinejoin="round" />)}
      </g>
    );
    marksLayer = (
      <g>
        {tags.filter((t) => t.show).map(({ b, box, y, label }) => (
          <text key={`b${b.i0}${b.side}`} x={(box.x0 + box.x1) / 2} y={y} textAnchor="middle" fontSize={10} fontWeight={700} fill={sideCol(b.side)} {...halo}>{label}</text>
        ))}
      </g>
    );
  }

  if (look === 'badges' || look === 'pills' || look === 'pillsHover' || look === 'whobox') {
    // the line keeps its width; over a minute a group moved it simply takes that group's colour.
    // Each burst (one side, moves no more than 2 minutes apart) gets a tag that names who and says
    // sold or bought: letter badges + total (badges), or one worded pill per group (pills).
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
    const bursts = burstsOf(raw);
    if (showAth) placed.push({ x0: L + 4, x1: L + 4 + athW(`ath ${usd(ath!)}`), y0: py(ath!) - 14, y1: py(ath!) - 1 });
    const PILL = 15, BADGE = 13;
    const lineHit = (bx: Box) => closes.some((y, i) => xs[i] > bx.x0 - 3 && xs[i] < bx.x1 + 3 && y > bx.y0 - 3 && y < bx.y1 + 3);
    // pills: only the burst under the pointer (and in 'pills' the biggest one, always) gets its words
    const ranked = [...bursts].sort((a, b) => b.tot - a.tot);
    const gap = (b: Burst) => (hover == null ? Infinity : hover < b.i0 ? b.i0 - hover : hover > b.i1 ? hover - b.i1 : 0);
    const near = ranked.filter((b) => gap(b) <= 2).sort((a, b) => gap(a) - gap(b))[0];
    const shown = look === 'whobox' ? [] : look === 'badges' ? ranked : [...new Set([look === 'pills' ? ranked[0] : undefined, near].filter((b): b is Burst => !!b))];
    // the hover box (HTML, 224 px wide) sits beside the pointer; the hovered pills step around it
    const tipBox = (): Box | null => {
      if (hover == null) return null;
      const nW = (marks.find((m) => m.minute === hover)?.sells.length ?? 0) + (buyMarks.find((m) => m.minute === hover)?.buys.length ?? 0);
      const th = 58 + (nW ? 9 + 18 * nW : 0);
      const x0 = xi(hover) > w / 2 ? xi(hover) - 14 - 226 : xi(hover) + 14;
      return { x0, x1: x0 + 226, y0: priceTop + 4, y1: priceTop + 4 + th };
    };
    const tags = shown.map((b) => {
      if (look !== 'badges' && b === near) { const t = tipBox(); if (t) placed.push(t); }
      const items = [...b.by].sort((p, q) => q[1] - p[1]);
      const verb = b.side === 'sell' ? 'sold' : 'bought';
      const rows = look !== 'badges'
        ? items.map(([g, p]) => ({ g, text: `${WHO[g]} ${verb} ${pc(p)}` }))
        : [];
      const tail = `${verb} ${pc(b.tot)}`;
      const W = look !== 'badges' ? Math.max(...rows.map((r) => r.text.length * CW * 0.94 + 12)) : items.length * (BADGE + 2) + 3 + tail.length * CW;
      const Hh = look !== 'badges' ? rows.length * (PILL + 2) - 2 : BADGE;
      const span = closes.slice(Math.max(0, b.i0 - 1), b.i1 + 1);
      const yLine = b.side === 'sell' ? Math.max(...span) : Math.min(...span);
      const ax = xi(b.peak) - bw / 2;
      let box: Box | null = null, first: Box | null = null;
      for (const dy of [9, 22, 36, 52, 70, 90]) {
        for (const dx of [0, -(W / 2 + 8), W / 2 + 8, -(W + 16), W + 16]) {
          const x0 = Math.min(w - R - 4 - W, Math.max(L + 2, ax - W / 2 + dx));
          const y0 = b.side === 'sell' ? yLine + dy : yLine - dy - Hh;
          const c: Box = { x0, x1: x0 + W, y0, y1: y0 + Hh };
          if (c.y0 < 2 || c.y1 > lowTop - 2) continue;
          first ??= c;
          if (placed.some((o) => hits(o, c)) || lineHit(c)) continue;
          box = c;
          break;
        }
        if (box) break;
      }
      if (!box && b === near && look !== 'badges') box = first; // the hovered burst always gets its words
      if (box) placed.push(box);
      return { b, items, rows, tail, box, ax, yLine };
    });
    priceLine = (
      <g>
        <defs>
          {bands.map((b) => <clipPath key={b.k} id={`${uid}q${b.k}`}><rect x={b.x0} y={priceTop - 30} width={b.x1 - b.x0} height={PH + 60} /></clipPath>)}
        </defs>
        <path d={full} fill="none" stroke={S.price} strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
        {bands.map((b) => <path key={b.k} d={full} clipPath={`url(#${uid}q${b.k})`} fill="none" stroke={b.col} strokeWidth={1.75} strokeLinejoin="round" />)}
      </g>
    );
    marksLayer = (
      <g>
        {/* connectors first, so no tag ever sits under another tag's line */}
        {tags.map(({ b, box, ax, yLine }) => {
          if (!box) return null;
          const sold = b.side === 'sell';
          const cx = Math.min(box.x1 - 4, Math.max(box.x0 + 4, ax));
          const y2 = sold ? box.y0 - 1 : box.y1 + 1;
          const y1 = sold ? yLine + 3 : yLine - 3;
          return Math.abs(y2 - y1) > 3 ? <line key={`c${b.i0}${b.side}`} x1={ax} y1={y1} x2={cx} y2={y2} stroke={S.axis} strokeWidth={1} /> : null;
        })}
        {tags.map(({ b, items, rows, tail, box }) => {
          if (!box) return null;
          const sold = b.side === 'sell';
          return (
            <g key={`k${b.i0}${b.side}`}>
              {look === 'badges' && (
                <g>
                  {items.map(([g], j) => {
                    const bx = box.x0 + j * (BADGE + 2) + BADGE / 2, by = box.y0 + BADGE / 2;
                    return (
                      <g key={g}>
                        <circle cx={bx} cy={by} r={BADGE / 2} fill={COL[g]} />
                        <text x={bx} y={by + 3.2} textAnchor="middle" fontSize={8.5} fontWeight={800} fill={S.onChip}>{LETTER[g]}</text>
                      </g>
                    );
                  })}
                  <text x={box.x0 + items.length * (BADGE + 2) + 3} y={box.y0 + 10} fontSize={10} fontWeight={700} fill={sideCol(b.side)} {...halo}>{tail}</text>
                </g>
              )}
              {look !== 'badges' && rows.map((r, j) => {
                const y = box.y0 + j * (PILL + 2);
                const col = COL[r.g];
                return (
                  <g key={j}>
                    <rect x={box.x0} y={y} width={box.x1 - box.x0} height={PILL} rx={3} fill={sold ? col : S.bg} stroke={col} strokeWidth={1.25} />
                    <text x={box.x0 + 6} y={y + 10.8} fontSize={9.5} fontWeight={700} fill={sold ? S.onChip : S.bright}>{r.text}</text>
                  </g>
                );
              })}
            </g>
          );
        })}
      </g>
    );
  }

  // ---- the strip under the price: volume, or (tape) big-wallet buys up and sales down
  let lowLayer: ReactNode;
  if (look === 'tape') {
    const mid = lowTop + lowH / 2;
    const half = lowH / 2 - 18; // room past the longest bar for its label
    const maxPct = Math.max(2, ...raw.map((e) => e.pct));
    const sy = (p: number) => (p / maxPct) * half;
    const tw = Math.max(4, Math.min(8, bw * 0.9));
    // stack groups that moved the same way in the same minute
    const acc = new Map<string, number>();
    const bars = raw.map((e) => {
      const k = `${e.i}${e.side}`;
      const base = acc.get(k) ?? 0;
      const h = Math.max(2, sy(e.pct));
      acc.set(k, base + h + 1);
      const y = e.side === 'buy' ? mid - 1 - base - h : mid + 1 + base;
      return { e, y, h };
    });
    const tags = byBig.map((e) => {
      const x0 = xi(e.i);
      const tot = acc.get(`${e.i}${e.side}`) ?? 0;
      const y = e.side === 'buy' ? Math.max(lowTop + 10, mid - tot - 5) : Math.min(lowTop + lowH - 2, mid + tot + 12);
      const label = `${e.side === 'sell' ? '−' : '+'}${pc(e.pct)}`;
      const lw = label.length * CW;
      const box: Box = { x0: x0 - lw / 2, x1: x0 + lw / 2, y0: y - 9, y1: y + 2 };
      const show = !placed.some((b) => hits(b, box));
      if (show) placed.push(box);
      return { e, x0, y, label, show };
    });
    lowLayer = (
      <g>
        <line x1={L} x2={w - R} y1={mid} y2={mid} stroke={S.axis} strokeOpacity={0.6} />
        <text x={L + 2} y={lowTop + 9} fontSize={9} letterSpacing=".08em" fill={S.axis}>BIG BUYS</text>
        <text x={L + 2} y={lowTop + lowH - 3} fontSize={9} letterSpacing=".08em" fill={S.axis}>BIG SALES</text>
        {bars.map(({ e, y, h }) => <rect key={`t${e.i}${e.g}${e.side}`} x={xi(e.i) - tw / 2} y={y} width={tw} height={h} rx={1.5} fill={COL[e.g]} />)}
        {tags.filter((t) => t.show).map(({ e, x0, y, label }) => (
          <text key={`l${e.i}${e.g}${e.side}`} x={x0} y={y} fontSize={9.5} textAnchor="middle" fontWeight={700} fill={sideCol(e.side)} {...halo}>{label}</text>
        ))}
        <text x={w - R + 8} y={mid - half + 8} fontSize={9.5} fill={S.axis}>+{pc(maxPct)}</text>
        <text x={w - R + 8} y={mid + half} fontSize={9.5} fill={S.axis}>−{pc(maxPct)}</text>
        {/* a faint guide from each move up to the price, so the eye finds the moment */}
        {merged.map((e) => <line key={`gd${e.i}${e.g}${e.side}`} x1={xi(e.i)} x2={xi(e.i)} y1={closes[e.i] + 4} y2={lowTop} stroke={COL[e.g]} strokeOpacity={0.22} strokeDasharray="2 3" />)}
      </g>
    );
  } else if (look === 'whovol') {
    // the volume bars say who: buys up, sales down; the big wallets' part in their group's colour
    // from the middle out, everyone else plain grey past it
    const mid = lowTop + WV / 2, half = WV / 2 - 3;
    const usdOf = (e: Ev) => (e.pct / 100) * minutes[e.i].mcap;
    const per = minutes.map((m, i) => {
      const evs = raw.filter((e) => e.i === i).sort((a, b) => LEGEND.indexOf(a.g) - LEGEND.indexOf(b.g));
      const bigB = evs.filter((e) => e.side === 'buy'), bigS = evs.filter((e) => e.side === 'sell');
      const sumB = bigB.reduce((s, e) => s + usdOf(e), 0), sumS = bigS.reduce((s, e) => s + usdOf(e), 0);
      return { bigB, bigS, totB: Math.max(m.buyUsd, sumB), totS: Math.max(m.sellUsd, sumS) };
    });
    const vmax = Math.max(1, ...per.map((p) => Math.max(p.totB, p.totS)));
    const sy = (v: number) => (v / vmax) * half;
    const tw = Math.max(1.5, Math.min(6, bw * 0.7));
    lowLayer = (
      <g>
        {per.map((p, i) => {
          const x0 = xi(i) - tw / 2;
          let up = mid - 0.5, dn = mid + 0.5;
          const parts: ReactNode[] = [];
          for (const e of p.bigB) { const h = sy(usdOf(e)); up -= h; parts.push(<rect key={`b${e.g}`} x={x0} y={up} width={tw} height={h} fill={COL[e.g]} />); }
          for (const e of p.bigS) { const h = sy(usdOf(e)); parts.push(<rect key={`s${e.g}`} x={x0} y={dn} width={tw} height={h} fill={COL[e.g]} />); dn += h; }
          const restB = sy(p.totB) - (mid - 0.5 - up), restS = sy(p.totS) - (dn - mid - 0.5);
          return (
            <g key={i}>
              {restB > 0.3 && <rect x={x0} y={up - restB} width={tw} height={restB} fill={S.axis} opacity={0.38} />}
              {restS > 0.3 && <rect x={x0} y={dn} width={tw} height={restS} fill={S.axis} opacity={0.38} />}
              {parts}
            </g>
          );
        })}
        <line x1={L} x2={w - R} y1={mid} y2={mid} stroke={S.line} />
        <text x={w - R + 8} y={lowTop + 10} fontSize={9.5} fill={S.axis}>buys</text>
        <text x={w - R + 8} y={lowTop + WV - 3} fontSize={9.5} fill={S.axis}>sales</text>
      </g>
    );
  } else {
    lowLayer = (
      <g>
        {look === 'lanes' && (() => {
          // one row per group: a sale hangs down from the row's middle, a buy stands up; height = share
          const sums = new Map<string, number>();
          for (const e of raw) { const k = `${e.i}|${e.side}|${e.g}`; sums.set(k, (sums.get(k) ?? 0) + e.pct); }
          const maxPct = Math.max(1, ...sums.values());
          const half = LANE / 2 - 1.5;
          const tw = Math.max(2, Math.min(6, bw * 0.8));
          return LEGEND.map((g, k) => {
            const midY = lowTop + k * LANE + LANE / 2;
            const sold = raw.filter((e) => e.g === g && e.side === 'sell').reduce((s, e) => s + e.pct, 0);
            const got = raw.filter((e) => e.g === g && e.side === 'buy').reduce((s, e) => s + e.pct, 0);
            const bars = [...sums].filter(([key]) => key.endsWith(`|${g}`)).map(([key, v]) => {
              const [i, side] = key.split('|');
              const h = Math.max(3, Math.sqrt(v / maxPct) * half);
              return <rect key={key} x={xi(+i) - tw / 2} y={side === 'sell' ? midY + 0.5 : midY - 0.5 - h} width={tw} height={h} rx={1} fill={COL[g]} />;
            });
            return (
              <g key={g}>
                <line x1={L} x2={w - R} y1={midY} y2={midY} stroke={S.line} />
                {bars}
                <text x={L + 2} y={midY - 2.5} fontSize={9} fill={S.axis} {...halo}>{WHO[g]}</text>
                {sold > 0 && <text x={w - R + 6} y={midY + 3.5} fontSize={9} fontWeight={700} fill={S.sell}>−{sold.toFixed(1)}</text>}
                {got > 0 && <text x={w - 3} y={midY + 3.5} fontSize={9} fontWeight={700} fill={S.buy} textAnchor="end">+{got.toFixed(1)}</text>}
              </g>
            );
          });
        })()}
        {minutes.map((m, i) => {
          const b = (m.buyUsd / vMax) * VH, s = (m.sellUsd / vMax) * VH;
          if (b + s < 0.5) return null;
          const base = volTop + VH;
          return (
            <g key={m.t}>
              <rect x={xi(i) - barW / 2} y={base - b} width={barW} height={b} fill={S.buy} opacity={0.45} />
              <rect x={xi(i) - barW / 2} y={base - b - s} width={barW} height={s} fill={S.sell} opacity={0.45} />
            </g>
          );
        })}
        <text x={w - R + 8} y={volTop + 10} fill={S.axis} fontSize={9.5}>vol</text>
      </g>
    );
  }

  const h = hover;
  const hmn = h != null ? minutes[h] : null;
  const tipLeft = h != null && xi(h) > w / 2;
  const here = h != null ? raw.filter((e) => e.i === h) : [];
  // whobox: the hover box names who moved in the burst nearest the pointer (within 2 minutes)
  const boxBursts = (() => {
    if (look !== 'whobox' || h == null) return [];
    const near = burstsOf(raw).filter((b) => gapTo(b, h) <= 2);
    const best = Math.min(...near.map((b) => gapTo(b, h)));
    return near.filter((b) => gapTo(b, h) === best).sort((a, b) => b.tot - a.tot);
  })();
  const walletsOf = (b: Burst, g: GroupKey) => {
    const by = new Map<string, { name: string; pct: number }>();
    for (let i = b.i0; i <= b.i1; i++) {
      const src = b.side === 'sell' ? marks.find((m) => m.minute === i)?.sells : buyMarks.find((m) => m.minute === i)?.buys;
      for (const t of src ?? []) {
        if (t.group !== g) continue;
        const o = by.get(t.wallet) ?? { name: t.tag ?? short(t.wallet), pct: 0 };
        o.pct += t.pct;
        by.set(t.wallet, o);
      }
    }
    return [...by.values()].sort((p, q) => q.pct - p.pct);
  };
  const hereWho = (e: Ev) => {
    const src = e.side === 'sell' ? marks.find((m) => m.minute === e.i)?.sells : buyMarks.find((m) => m.minute === e.i)?.buys;
    return (src ?? []).filter((t) => t.group === e.g);
  };

  return (
    <section style={{ background: S.bg, border: `1px solid ${S.line}`, color: S.text }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, padding: '8px 12px', background: S.head, borderBottom: `1px solid ${S.line}`, fontSize: 10.5, letterSpacing: '.12em', textTransform: 'uppercase', fontWeight: 600, color: S.axis }}>
        <b style={{ color: S.bright }}>{title}</b><span>1m · last 3h</span>
        <span style={{ marginLeft: 'auto', display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
          <LookKey look={look} S={S} />
          {LEGEND.map((g) => (
            <span key={g} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              {look === 'badges'
                ? <span style={{ width: 13, height: 13, background: COL[g], borderRadius: 7, display: 'inline-grid', placeItems: 'center', color: S.onChip, fontSize: 8.5, fontWeight: 800, letterSpacing: 0 }}>{LETTER[g]}</span>
                : <span style={{ width: 9, height: 9, background: COL[g], display: 'inline-block', borderRadius: 2 }} />}{WHO[g]}
            </span>
          ))}
        </span>
      </div>
      <div ref={wrap} className={x.chart} tabIndex={0} onKeyDown={onKey} onBlur={() => setHover(null)}
        role="img" aria-label={`Market cap per minute, ${usd(minutes[0].mcap)} to ${usd(last.mcap)}, with ${merged.length} big buys and sales marked`}>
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

          {look === 'tape' && lowLayer}
          {priceLine}
          {marksLayer}

          <g>
            <line x1={xs[n - 1]} x2={w - R} y1={closes[n - 1]} y2={closes[n - 1]} stroke={S.price} strokeOpacity={0.35} strokeDasharray="1 3" />
            <rect x={w - R + 2} y={closes[n - 1] - 9} width={R - 4} height={18} rx={3} fill={S.price} />
            <text x={w - R + 8} y={closes[n - 1] + 4} fill={S.bg} fontSize={10.5} fontWeight={700}>{usd(last.mcap)}</text>
          </g>

          {look !== 'tape' && lowLayer}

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
                  {[...b.by].sort((p, q) => q[1] - p[1]).map(([g, p]) => {
                    const ws = boxBursts.length > 1 ? [] : walletsOf(b, g); // two bursts at once: groups only, so the box stays short
                    return (
                      <div key={g}>
                        <div className={x.tipRow}>
                          <span style={{ color: S.bright }}><i style={{ background: COL[g], width: 8, height: 8, borderRadius: 2 }} />{WHO[g]} {verb}</span>
                          <span style={{ color: sideCol(b.side), fontWeight: 700 }}>{pc(p)}</span>
                        </div>
                        {ws.length > 1 && ws.slice(0, 3).map((t) => (
                          <div key={t.name} className={x.tipRow} style={{ paddingLeft: 14, fontSize: 10.5, lineHeight: '15px' }}>
                            <span style={{ color: S.axis }}>{t.name}</span><span style={{ color: S.axis }}>{pc(t.pct)}</span>
                          </div>
                        ))}
                        {ws.length === 1 && (
                          <div className={x.tipRow} style={{ paddingLeft: 14, fontSize: 10.5, lineHeight: '15px' }}><span style={{ color: S.axis }}>{ws[0].name}</span><span /></div>
                        )}
                        {ws.length > 3 && <div className={x.tipRow} style={{ paddingLeft: 14, fontSize: 10.5, lineHeight: '15px', color: S.axis }}>+{ws.length - 3} more</div>}
                      </div>
                    );
                  })}
                </div>
              );
            })}
            {look !== 'whobox' && here.length > 0 && (
              <div className={x.tipGroup} style={{ borderColor: S.line }}>
                {here.flatMap((e) => hereWho(e).map((t) => (
                  <div key={`${e.side}${t.wallet}`} className={x.tipRow}>
                    <span style={{ color: S.axis }}><i style={{ background: COL[t.group], width: 8, height: 8, borderRadius: 2 }} />{t.tag ?? short(t.wallet)} {e.side === 'sell' ? 'sold' : 'bought'}</span>
                    <span style={{ color: sideCol(e.side), fontWeight: 700 }}>{pc(t.pct)}</span>
                  </div>
                )))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

// the one-line key for how a look shows buy vs sell
function LookKey({ look, S }: { look: PriceLook; S: Skin }) {
  const k = { display: 'inline-flex', alignItems: 'center', gap: 5 } as const;
  if (look === 'stems') return (
    <span style={k}>
      <svg width={26} height={14} aria-hidden>
        <line x1={6} x2={6} y1={2} y2={9} stroke={S.text} strokeWidth={1.5} /><rect x={3} y={8} width={6} height={6} rx={1} fill={S.text} />
        <line x1={20} x2={20} y1={12} y2={5} stroke={S.text} strokeWidth={1.5} /><rect x={17} y={0} width={6} height={6} rx={3} fill={S.text} />
      </svg>
      down = sold · up = bought
    </span>
  );
  if (look === 'flags') return (
    <span style={k}>
      <span style={{ width: 14, height: 9, background: S.text, borderRadius: 2, display: 'inline-block' }} />sold
      <span style={{ width: 14, height: 9, border: `1.25px solid ${S.text}`, borderRadius: 2, display: 'inline-block', marginLeft: 4 }} />bought
    </span>
  );
  if (look === 'paint') return (
    <span style={k}>
      <svg width={30} height={14} aria-hidden>
        <path d="M1,4 L29,10" stroke={S.text} strokeWidth={1.5} /><path d="M9,5.7 L15,6.9" stroke={COL.launch} strokeWidth={3.5} /><path d="M15,6.9 L21,8.1" stroke={COL.top} strokeWidth={3.5} />
      </svg>
      colour on the line = who moved
    </span>
  );
  if (look === 'lanes' || look === 'whovol') return <span style={k}>bar down = sold · up = bought</span>;
  if (look === 'line') return (
    <span style={k}>
      <span style={{ width: 14, height: 3, background: S.sell, display: 'inline-block' }} />sold
      <span style={{ width: 14, height: 3, background: S.buy, display: 'inline-block', marginLeft: 4 }} />bought
    </span>
  );
  return null;
}

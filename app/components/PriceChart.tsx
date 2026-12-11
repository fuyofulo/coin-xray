'use client';

// The price chart: market cap per minute as a white line, and where big wallets bought or sold.
// Plain SVG, no library. Over a minute a group moved, the line and that minute's volume bar take the
// group's colour (the supply map's colours); the hover box says who moved, how much, bought or sold.
// Zoom works on time only; the price scale always fits the minutes in view.

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { BuyMark, GroupKey, Mark, Minute, Trader } from '@/lib/types';
import { LOCKED } from './SupplyOptions';
import x from './x.module.css';

export type SkinKey = 'ink' | 'navy' | 'graphite' | 'paper';
// how the reader zooms: range buttons + drag to move; drag across to zoom; an overview strip with a
// window; or wheel / pinch like a trading terminal (with the range buttons too)
export type ZoomStyle = 'buttons' | 'brush' | 'navigator' | 'wheel';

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
const PH_DEFAULT = 236; // height of the price area; a page can ask for more
const VH = 26;
const AX = 22;
const NAVH = 34; // the overview strip (navigator style)
const RANGES = [15, 30, 60]; // minutes, for the range buttons
const MINLEN = 8; // the closest zoom, in minutes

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
const dur = (m: number) => (m >= 60 ? `${+(m / 60).toFixed(m % 60 ? 1 : 0)}h` : `${m}m`);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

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

// what is in view: how many minutes, ending where (a minute's timestamp, or null = the latest minute,
// so a live chart keeps following new minutes). null view = everything.
type View = { len: number; end: number | null } | null;
type Drag =
  | { kind: 'pan'; x0: number; i0: number; i1: number }
  | { kind: 'brush'; a: number; b: number }
  | { kind: 'nav'; part: 'move' | 'left' | 'right'; x0: number; i0: number; i1: number };

type Props = { minutes: Minute[]; marks: Mark[]; buyMarks: BuyMark[]; ath: number | null; skin?: SkinKey; title?: string; zoom?: ZoomStyle; priceH?: number;
  onHover?: (i: number | null) => void }; // the minute under the pointer, for the supply map

export function PriceChart({ minutes, marks, buyMarks, ath, skin = 'graphite', title = 'MCAP', zoom = 'buttons', priceH = PH_DEFAULT, onHover }: Props) {
  const PH = priceH;
  const S = SKINS[skin];
  const wrap = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [w, setW] = useState(880);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => { onHover?.(hover); }, [hover, onHover]);
  const [view, setView] = useState<View>(null);
  const [sel, setSel] = useState<{ a: number; b: number } | null>(null);
  const drag = useRef<Drag | null>(null);
  const touches = useRef(new Map<number, number>());
  const pinch = useRef<{ d0: number; i0: number; i1: number } | null>(null);
  const wheelAcc = useRef(0);
  const onWheelRef = useRef<((e: WheelEvent) => void) | null>(null);
  const uid = useId().replace(/:/g, '');
  const n = minutes.length;
  const has = n > 0;

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(320, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [has]);

  // the wheel has to be a non-passive listener to stop the page scrolling while it zooms
  useEffect(() => {
    const el = svgRef.current;
    if (!el || zoom !== 'wheel') return;
    const fn = (e: WheelEvent) => onWheelRef.current?.(e);
    el.addEventListener('wheel', fn, { passive: false });
    return () => el.removeEventListener('wheel', fn);
  }, [has, zoom]);

  const raw = moves(marks, buyMarks, n);
  const bursts = burstsOf(raw);

  const priceTop = 14;
  const volTop = priceTop + PH + 6;
  const axTop = volTop + VH + 4;
  const navTop = axTop + AX + 2;
  const H = axTop + AX + (zoom === 'navigator' ? NAVH + 10 : 0);
  const plotW = w - L - R;

  // ---- the minutes in view
  const minLen = Math.min(n, MINLEN);
  let i0 = 0, i1 = n - 1;
  if (view && n) {
    const len = clamp(view.len, minLen, n);
    let e = view.end == null ? n - 1 : minutes.findIndex((m) => m.t >= view.end!);
    if (e < 0) e = n - 1;
    i0 = e - len + 1; i1 = e;
    if (i0 < 0) { i0 = 0; i1 = len - 1; }
  }
  const k = i1 - i0 + 1;
  const zoomed = k < n;
  const setRange = (s: number, e: number) => {
    const len = Math.max(minLen, Math.round(e - s + 1));
    if (len >= n) { setView(null); return; }
    let a = Math.round(s);
    a = clamp(a, 0, n - len);
    const b = a + len - 1;
    setView({ len, end: b >= n - 1 ? null : minutes[b].t });
  };

  const bw = plotW / Math.max(1, k);
  const xi = (i: number) => L + (i - i0 + 0.5) * bw;
  const idxAt = (px: number) => clamp(i0 + Math.floor((px - L) / bw), i0, i1);
  const nx = (i: number) => L + (i / Math.max(1, n)) * plotW; // navigator x of a minute's left edge
  const svgX = (clientX: number) => {
    const r = svgRef.current?.getBoundingClientRect();
    return r ? ((clientX - r.left) / r.width) * w : 0;
  };
  const svgY = (clientY: number) => {
    const r = svgRef.current?.getBoundingClientRect();
    return r ? ((clientY - r.top) / r.height) * H : 0;
  };

  // the wheel: up/down zooms around the pointer, sideways moves; a trackpad's small steps add up
  useEffect(() => {
    onWheelRef.current = (e: WheelEvent) => {
      if (!n) return;
      e.preventDefault();
      const px = svgX(e.clientX);
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        wheelAcc.current += e.deltaX;
        const steps = Math.trunc(wheelAcc.current / Math.max(8, bw));
        if (steps) { wheelAcc.current = 0; setRange(i0 + steps, i1 + steps); }
        return;
      }
      wheelAcc.current += e.deltaY;
      if (Math.abs(wheelAcc.current) < 40) return;
      const out = wheelAcc.current > 0, f0 = 1.25 ** clamp(Math.abs(wheelAcc.current) / 100, 1, 4);
      wheelAcc.current = 0;
      const f = clamp((px - L) / plotW, 0, 1);
      const len = k;
      const next = clamp(Math.round(out ? len * f0 + 1 : len / f0), minLen, n);
      const anchor = i0 + f * len;
      const s = anchor - f * next;
      setRange(s, s + next - 1);
    };
  });

  if (!n) {
    return <div ref={wrap} style={{ background: S.bg, color: S.axis, padding: 14, fontSize: 11 }}>No trades yet.</div>;
  }

  // ---- price scale: fits what is in view
  let lo = Infinity, hi = -Infinity;
  for (let i = i0; i <= i1; i++) { const v = minutes[i].mcap; if (v < lo) lo = v; if (v > hi) hi = v; }
  // zoomed in, the ath line shows only when it is already near the view, so it never flattens the line
  const showAth = ath != null && ath > 0 && ath <= hi * (zoomed ? 1.03 : 1.25);
  if (showAth && ath! > hi) hi = ath!;
  const span = hi - lo || hi * 0.1 || 1;
  lo = Math.max(0, lo - span * 0.08);
  hi = hi + span * 0.08;
  const py = (v: number) => priceTop + PH - ((v - lo) / (hi - lo)) * PH;
  const pTicks = ticks(lo, hi, 4);
  const p0 = Math.max(0, i0 - 1), p1 = Math.min(n - 1, i1 + 1); // one minute past each edge, clipped
  const idx = Array.from({ length: p1 - p0 + 1 }, (_, j) => p0 + j);
  const xs = idx.map(xi);
  const ys = idx.map((i) => py(minutes[i].mcap));
  const yOf = (i: number) => py(minutes[i].mcap);
  const last = minutes[n - 1];
  const lastY = clamp(yOf(n - 1), priceTop + 9, priceTop + PH - 9);

  let vMax = 1;
  for (let i = i0; i <= i1; i++) vMax = Math.max(vMax, minutes[i].buyUsd + minutes[i].sellUsd);
  const barW = Math.max(1, Math.min(14, bw * 0.62));

  const MIN = 60_000;
  const every = [1, 2, 5, 10, 15, 30, 60, 120].find((s) => s * bw >= 70) ?? 240;
  const tIdx: number[] = [];
  for (let i = i0; i <= i1; i++) if (Math.round(minutes[i].t / MIN) % every === 0) tIdx.push(i);

  // ---- pointer: hover always; drag pans, selects, or moves the overview window, by style
  const canPan = zoom === 'wheel' || ((zoom === 'buttons' || zoom === 'navigator') && zoomed);
  const onDown = (e: PointerEvent<SVGSVGElement>) => {
    const px = svgX(e.clientX), pyy = svgY(e.clientY);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (zoom === 'navigator' && pyy >= navTop) {
      const wx0 = nx(i0), wx1 = nx(i1 + 1);
      if (Math.abs(px - wx0) < 9) drag.current = { kind: 'nav', part: 'left', x0: px, i0, i1 };
      else if (Math.abs(px - wx1) < 9) drag.current = { kind: 'nav', part: 'right', x0: px, i0, i1 };
      else if (px > wx0 && px < wx1) drag.current = { kind: 'nav', part: 'move', x0: px, i0, i1 };
      else {
        // a click outside the window centres it there
        const c = ((px - L) / plotW) * n;
        const s = clamp(Math.round(c - k / 2), 0, n - k);
        setRange(s, s + k - 1);
        drag.current = { kind: 'nav', part: 'move', x0: px, i0: s, i1: s + k - 1 };
      }
      return;
    }
    setHover(idxAt(px));
    if (zoom === 'wheel' && e.pointerType === 'touch') {
      touches.current.set(e.pointerId, e.clientX);
      if (touches.current.size === 2) {
        const [a, b] = [...touches.current.values()];
        pinch.current = { d0: Math.max(20, Math.abs(a - b)), i0, i1 };
        drag.current = null;
        return;
      }
    }
    if (zoom === 'brush') { const a = idxAt(px); drag.current = { kind: 'brush', a, b: a }; setSel({ a, b: a }); }
    else if (canPan) drag.current = { kind: 'pan', x0: px, i0, i1 };
  };
  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const px = svgX(e.clientX), pyy = svgY(e.clientY);
    const d = drag.current;
    if (pinch.current && touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId, e.clientX);
      const [a, b] = [...touches.current.values()];
      const p = pinch.current;
      const len = clamp(Math.round(((p.i1 - p.i0 + 1) * p.d0) / Math.max(20, Math.abs(a - b))), minLen, n);
      const c = (p.i0 + p.i1) / 2;
      setRange(c - len / 2, c - len / 2 + len - 1);
      return;
    }
    if (d?.kind === 'nav') {
      const dm = Math.round(((px - d.x0) / plotW) * n);
      if (d.part === 'move') setRange(d.i0 + dm, d.i1 + dm);
      else if (d.part === 'left') setRange(clamp(d.i0 + dm, 0, d.i1 - minLen + 1), d.i1);
      else { const e1 = clamp(d.i1 + dm, d.i0 + minLen - 1, n - 1); setView(e1 - d.i0 + 1 >= n ? null : { len: e1 - d.i0 + 1, end: e1 >= n - 1 ? null : minutes[e1].t }); }
      return;
    }
    if (zoom === 'navigator' && pyy >= navTop) { setHover(null); return; }
    setHover(idxAt(px));
    if (d?.kind === 'pan') {
      const dm = Math.round((px - d.x0) / bw);
      if (dm) setRange(d.i0 - dm, d.i1 - dm);
    } else if (d?.kind === 'brush') { d.b = idxAt(px); setSel({ a: d.a, b: d.b }); }
  };
  const onUp = (e: PointerEvent<SVGSVGElement>) => {
    touches.current.delete(e.pointerId);
    if (touches.current.size < 2) pinch.current = null;
    const d = drag.current;
    if (d?.kind === 'brush') {
      d.b = idxAt(svgX(e.clientX));
      const a = Math.min(d.a, d.b), b = Math.max(d.a, d.b);
      if (b - a >= 2) setRange(a, b);
      setSel(null);
    }
    drag.current = null;
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') { setView(null); return; }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    setHover((h) => clamp((h ?? i1) + (e.key === 'ArrowLeft' ? -1 : 1), i0, i1));
  };

  const halo = { stroke: S.bg, strokeWidth: 3.5, paintOrder: 'stroke' as const, strokeLinejoin: 'round' as const };
  const sideCol = (s: 'buy' | 'sell') => (s === 'sell' ? S.sell : S.buy);

  // over a minute a group moved, the line takes that group's colour; several groups sit side by side
  const full = linePath(xs, ys);
  const byMin = new Map<number, GroupKey[]>();
  for (const e of raw) {
    if (e.i < i0 || e.i > i1 + 1) continue;
    const gs = byMin.get(e.i) ?? []; if (!gs.includes(e.g)) gs.push(e.g); byMin.set(e.i, gs);
  }
  const bands: { k: string; x0: number; x1: number; col: string }[] = [];
  for (const [i, gs] of byMin) {
    gs.sort((a, b) => LEGEND.indexOf(a) - LEGEND.indexOf(b));
    const pw = Math.max(bw / gs.length, 3);
    let x0 = xi(i) - bw / 2 - (pw * gs.length) / 2;
    gs.forEach((g) => { bands.push({ k: `${i}${g}`, x0, x1: x0 + pw, col: COL[g] }); x0 += pw; });
  }

  const h = hover != null && hover >= i0 && hover <= i1 ? hover : null;
  const hmn = h != null ? minutes[h] : null;
  const tipLeft = h != null && xi(h) > w / 2;
  // the hover box names who moved in the burst(s) nearest the pointer, within 2 minutes
  const boxBursts = (() => {
    if (h == null) return [];
    const near = bursts.filter((b) => gapTo(b, h) <= 2);
    const best = Math.min(...near.map((b) => gapTo(b, h)));
    return near.filter((b) => gapTo(b, h) === best).sort((a, b) => b.tot - a.tot);
  })();

  // ---- header controls
  const btn = (on: boolean) => ({ font: 'inherit', fontSize: 10, letterSpacing: '.08em', padding: '2px 7px', cursor: 'pointer', borderRadius: 3, border: `1px solid ${on ? S.axis : S.line}`, background: on ? S.line : 'transparent', color: on ? S.bright : S.axis });
  const ranges = RANGES.filter((r) => r < n);
  const showRanges = zoom !== 'brush';
  const hint = zoom === 'brush' ? 'drag across to zoom' : zoom === 'wheel' ? 'scroll to zoom · drag to move' : zoom === 'navigator' ? 'drag the window below' : '';

  return (
    <section style={{ background: S.bg, border: `1px solid ${S.line}`, color: S.text }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, padding: '8px 12px', background: S.head, borderBottom: `1px solid ${S.line}`, fontSize: 10.5, letterSpacing: '.12em', textTransform: 'uppercase', fontWeight: 600, color: S.axis }}>
        <b style={{ color: S.bright }}>{title}</b>
        <span>{zoomed ? `${hm(minutes[i0].t)}–${hm(minutes[i1].t)} · ${dur(k)}` : `1m · last ${dur(n)}`}</span>
        <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
          {showRanges && ranges.map((r) => (
            <button key={r} style={btn(zoomed && view?.end == null && k === r)} onClick={() => setView({ len: r, end: null })}>{dur(r)}</button>
          ))}
          {showRanges && <button style={btn(!zoomed)} onClick={() => setView(null)}>all</button>}
          {!showRanges && zoomed && <button style={btn(false)} onClick={() => setView(null)}>reset zoom</button>}
          {hint && w >= 600 && !(zoom === 'brush' && zoomed) && <span style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 400, marginLeft: 4 }}>{hint}</span>}
        </span>
        <span style={{ marginLeft: 'auto', display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
          {LEGEND.map((g) => (
            <span key={g} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span style={{ width: 9, height: 9, background: COL[g], display: 'inline-block', borderRadius: 2 }} />{WHO[g]}
            </span>
          ))}
        </span>
      </div>
      <div ref={wrap} className={x.chart} tabIndex={0} onKeyDown={onKey} onBlur={() => setHover(null)}
        role="img" aria-label={`Market cap per minute, ${usd(minutes[i0].mcap)} to ${usd(minutes[i1].mcap)}, with ${bursts.length} big buys and sales marked`}>
        <svg ref={svgRef} width={w} height={H} viewBox={`0 0 ${w} ${H}`}
          style={{ display: 'block', touchAction: 'pan-y', cursor: zoom === 'brush' ? 'crosshair' : canPan ? 'grab' : undefined, userSelect: 'none' }}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
          onPointerLeave={() => { if (!drag.current) setHover(null); }} onDoubleClick={() => setView(null)}>
          <defs>
            <clipPath id={`${uid}plot`}><rect x={L} y={priceTop - 8} width={plotW} height={PH + 16} /></clipPath>
            {bands.map((b) => <clipPath key={b.k} id={`${uid}q${b.k}`}><rect x={b.x0} y={priceTop - 30} width={b.x1 - b.x0} height={PH + 60} /></clipPath>)}
          </defs>
          {pTicks.map((v) => (
            <g key={v}>
              <line x1={L} x2={w - R} y1={py(v)} y2={py(v)} stroke={S.grid} />
              {Math.abs(py(v) - lastY) > 14 && py(v) < priceTop + PH - 8 && <text x={w - R + 8} y={py(v) + 3.5} fill={S.axis} fontSize={10}>{usd(v)}</text>}
            </g>
          ))}
          {showAth && (
            <g>
              <line x1={L} x2={w - R} y1={py(ath!)} y2={py(ath!)} stroke={S.axis} strokeOpacity={0.7} strokeDasharray="2 4" />
              <text x={L + 4} y={py(ath!) - 5} fill={S.axis} fontSize={9.5} {...halo}>ath {usd(ath!)}</text>
            </g>
          )}

          {sel && (
            <rect x={xi(Math.min(sel.a, sel.b)) - bw / 2} y={priceTop} width={(Math.abs(sel.b - sel.a) + 1) * bw} height={volTop + VH - priceTop}
              fill={S.price} fillOpacity={0.07} stroke={S.axis} strokeDasharray="3 3" />
          )}

          <g clipPath={`url(#${uid}plot)`}>
            <path d={full} fill="none" stroke={S.price} strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
            {bands.map((b) => <path key={b.k} d={full} clipPath={`url(#${uid}q${b.k})`} fill="none" stroke={b.col} strokeWidth={1.75} strokeLinejoin="round" />)}
          </g>

          <g>
            {i1 === n - 1 && <line x1={xi(n - 1)} x2={w - R} y1={lastY} y2={lastY} stroke={S.price} strokeOpacity={0.35} strokeDasharray="1 3" />}
            <rect x={w - R + 2} y={lastY - 9} width={R - 4} height={18} rx={3} fill={S.price} />
            <text x={w - R + 8} y={lastY + 4} fill={S.bg} fontSize={10.5} fontWeight={700}>{usd(last.mcap)}</text>
          </g>

          {/* volume: buys and sales; a minute a big wallet moved is split by who moved, in their colours */}
          {idx.filter((i) => i >= i0 && i <= i1).map((i) => {
            const m = minutes[i];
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

          {tIdx.map((i) => <text key={i} x={clamp(xi(i), L + 16, w - R - 16)} y={axTop + 14} fill={S.axis} fontSize={10} textAnchor="middle">{hm(minutes[i].t)}</text>)}

          {zoom === 'navigator' && (() => {
            let nlo = Infinity, nhi = -Infinity;
            for (const m of minutes) { if (m.mcap < nlo) nlo = m.mcap; if (m.mcap > nhi) nhi = m.mcap; }
            const ny = (v: number) => navTop + NAVH - 4 - ((v - nlo) / (nhi - nlo || 1)) * (NAVH - 8);
            const d = linePath(minutes.map((_, i) => nx(i + 0.5)), minutes.map((m) => ny(m.mcap)));
            const wx0 = nx(i0), wx1 = nx(i1 + 1);
            return (
              <g>
                <rect x={L} y={navTop} width={plotW} height={NAVH} fill="none" stroke={S.line} />
                <path d={d} fill="none" stroke={S.axis} strokeWidth={1} />
                <rect x={wx0} y={navTop} width={Math.max(4, wx1 - wx0)} height={NAVH} fill={S.price} fillOpacity={0.08} stroke={S.axis} style={{ cursor: 'grab' }} />
                <rect x={wx0 - 2.5} y={navTop + NAVH / 2 - 8} width={5} height={16} rx={2} fill={S.axis} style={{ cursor: 'ew-resize' }} />
                <rect x={wx1 - 2.5} y={navTop + NAVH / 2 - 8} width={5} height={16} rx={2} fill={S.axis} style={{ cursor: 'ew-resize' }} />
              </g>
            );
          })()}

          {h != null && (
            <g pointerEvents="none">
              <line x1={xi(h)} x2={xi(h)} y1={priceTop} y2={axTop} stroke={S.axis} strokeOpacity={0.8} />
              <circle cx={xi(h)} cy={yOf(h)} r={4} fill={S.price} stroke={S.bg} strokeWidth={2} />
              <rect x={clamp(xi(h), L + 16, w - R - 16) - 22} y={axTop + 2} width={44} height={16} rx={3} fill={S.line} />
              <text x={clamp(xi(h), L + 16, w - R - 16)} y={axTop + 14} fill={S.bright} fontSize={10} textAnchor="middle">{hm(minutes[h].t)}</text>
            </g>
          )}
        </svg>

        {hmn && h != null && !sel && (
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

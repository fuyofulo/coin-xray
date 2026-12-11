'use client';

// Our own chart: market cap on top, who holds the supply underneath, one time axis and one crosshair.
// Plain SVG, no chart library. Colours are the supply map's locked palette, so a sale dot on the
// price line, its band underneath and its tile in the map all wear the same colour.

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { GroupKey, Mark, Minute } from '@/lib/types';
import { LOCKED } from './SupplyOptions';
import x from './x.module.css';

export type FlowVariant = 'stack' | 'insiders' | 'lanes';
type Props = { minutes: Minute[]; marks: Mark[]; ath: number | null; since?: number | null; variant?: FlowVariant; candles?: boolean };

const COL = LOCKED.c;
const NAME: Record<GroupKey, string> = { pool: 'pool', launch: 'launch buyers', top: 'top 10', dev: 'dev', rest: 'everyone else' };
const SURFACE = '#0c1015';
const GRID = '#141a22';
const AXIS = '#566170';
const TEXT = '#c9d1dc';
const BRIGHT = '#eef2f6';
const MUTE = '#6b7686';
const BUY = '#3da5ff';
const SELL = '#ff6b4a';
const PRICE = '#dbe3ec';

// layout, px
const L = 10, R = 66, TOP = 12;
const PH = 214; // price
const VH = 30; // volume strip
const GAP = 28; // between the price block and the supply pane (holds the pane title)
const SH = 118; // supply pane for stack / insiders
const LANE = 30, LANE_GAP = 8;
const AX = 22; // time axis
const LANES: GroupKey[] = ['launch', 'top', 'dev', 'rest'];
const STACK: GroupKey[] = ['dev', 'launch', 'top', 'rest', 'pool']; // bottom → top
const INSIDERS: GroupKey[] = ['dev', 'launch', 'top'];

const usd = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `$${(v / 1e3).toFixed(a >= 1e5 ? 0 : 1)}k`;
  if (a >= 1e3) return `$${(v / 1e3).toFixed(1)}k`;
  return `$${v.toFixed(0)}`;
};
const hm = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
const p2 = (v: number) => `${v.toFixed(v >= 10 ? 1 : 2)}%`;
const sg = (v: number) => `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(Math.abs(v) >= 10 ? 1 : 2)}`;

function niceStep(span: number, n: number) {
  const raw = span / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const f = raw / mag;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
}
function ticks(lo: number, hi: number, n: number) {
  const s = niceStep(hi - lo || 1, n);
  const out: number[] = [];
  for (let v = Math.ceil(lo / s) * s; v <= hi + 1e-9; v += s) out.push(v);
  return out;
}

// one path along the tops of a stacked band, then back along its bottom
function bandPath(xs: number[], top: number[], bot: number[]) {
  if (!xs.length) return '';
  let d = `M${xs[0]},${top[0]}`;
  for (let i = 1; i < xs.length; i++) d += `L${xs[i]},${top[i]}`;
  for (let i = xs.length - 1; i >= 0; i--) d += `L${xs[i]},${bot[i]}`;
  return `${d}Z`;
}
const linePath = (xs: number[], ys: number[]) => xs.map((v, i) => `${i ? 'L' : 'M'}${v},${ys[i]}`).join('');
// steps: holdings change at the minute, not gradually between minutes
function stepPath(xs: number[], ys: number[], half: number) {
  let d = '';
  for (let i = 0; i < xs.length; i++) {
    d += i ? `L${xs[i] - half},${ys[i - 1]}L${xs[i] - half},${ys[i]}` : `M${xs[i] - half},${ys[i]}`;
    if (i === xs.length - 1) d += `L${xs[i] + half},${ys[i]}`;
  }
  return d;
}

// stacked bands, bottom group first: one closed path per group
function stackBands(xs: number[], sup: Record<GroupKey, number>[], keys: GroupKey[], yy: (v: number) => number) {
  let base = sup.map(() => 0);
  return keys.map((g) => {
    const top = sup.map((s, j) => base[j] + s[g]);
    const d = bandPath(xs, top.map(yy), base.map(yy));
    base = top;
    return { g, d };
  });
}

export function FlowChart({ minutes, marks, ath, since = null, variant = 'stack', candles = false }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(860);
  const [hover, setHover] = useState<number | null>(null);
  const pid = `hatch-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(320, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = minutes.length;
  const lanesH = LANES.length * LANE + (LANES.length - 1) * LANE_GAP;
  const supH = variant === 'lanes' ? lanesH : SH;
  const priceTop = TOP, volTop = priceTop + PH + 4, supTop = volTop + VH + GAP, axTop = supTop + supH;
  const H = axTop + AX;
  const plotW = w - L - R;

  if (!n) {
    return <div ref={wrap} className={x.chart}><div className={x.empty} style={{ height: H }}>No trades yet.</div></div>;
  }

  const bw = plotW / n;
  const xi = (i: number) => L + (i + 0.5) * bw;
  const xs = minutes.map((_, i) => xi(i));

  // ---- price scale
  let lo = Infinity, hi = -Infinity;
  for (const m of minutes) {
    const a = candles ? m.low : m.mcap, b = candles ? m.high : m.mcap;
    if (a < lo) lo = a;
    if (b > hi) hi = b;
  }
  const showAth = ath != null && ath > 0 && ath <= hi * 1.25;
  if (showAth && ath! > hi) hi = ath!;
  const pad = (hi - lo) * 0.08 || hi * 0.05 || 1;
  lo = Math.max(0, lo - pad); hi += pad;
  const py = (v: number) => priceTop + PH - ((v - lo) / (hi - lo)) * PH;
  const pTicks = ticks(lo, hi, 4);
  const closes = minutes.map((m) => py(m.mcap));
  const last = minutes[n - 1];

  // ---- volume
  const vMax = Math.max(1, ...minutes.map((m) => m.buyUsd + m.sellUsd));
  const vy = (v: number) => (v / vMax) * VH;
  const barW = Math.max(1, Math.min(6, bw * 0.62));

  // ---- time ticks: every 15 / 30 / 60 min, whatever keeps labels ~70 px apart
  const MIN = 60_000;
  const every = [15, 30, 60, 120].find((k) => (k * plotW) / n >= 70) ?? 240;
  const tIdx: number[] = [];
  minutes.forEach((m, i) => { if (Math.round(m.t / MIN) % every === 0) tIdx.push(i); });

  // ---- supply
  const k0 = minutes.findIndex((m) => m.supply != null);
  const sx = k0 < 0 ? [] : xs.slice(k0);
  const sup = k0 < 0 ? [] : minutes.slice(k0).map((m) => m.supply!);
  const sinceIdx = since != null ? minutes.findIndex((m) => m.t + MIN > since) : -1;

  // ---- sales on the price line
  const dots = marks
    .filter((mk) => mk.minute >= 0 && mk.minute < n)
    .map((mk) => ({ mk, i: mk.minute, g: (mk.sells?.[0]?.group ?? 'rest') as GroupKey, r: Math.max(3.5, Math.min(8, 2.5 + Math.sqrt(mk.pct) * 2.2)) }));
  const marksAt = new Map<number, Mark>(marks.map((mk) => [mk.minute, mk]));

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

  // ---- supply pane drawings
  let supply: React.ReactNode = null;
  let supAxis: React.ReactNode = null;
  let supTitle = '';
  if (variant === 'stack') {
    supTitle = 'who holds · share of supply';
    const yy = (v: number) => supTop + SH - (v / 100) * SH;
    supply = stackBands(sx, sup, STACK, yy).map(({ g, d }) => {
      return (
        <g key={g}>
          <path d={d} fill={COL[g]} stroke={SURFACE} strokeWidth={1} strokeLinejoin="round" />
          {g === 'pool' && <path d={d} fill={`url(#${pid})`} />}
        </g>
      );
    });
    // labels in the right margin for bands tall enough to carry one
    let acc = 0;
    const now = sup[sup.length - 1];
    supAxis = now && STACK.map((g) => {
      const mid = yy(acc + now[g] / 2);
      acc += now[g];
      if ((now[g] / 100) * SH < 13) return null;
      return <text key={g} x={w - R + 8} y={mid + 3.5} fill={TEXT} fontSize={10}>{p2(now[g])}</text>;
    });
  } else if (variant === 'insiders') {
    supTitle = 'insiders · launch buyers + top 10 + dev, share of supply';
    const tot = sup.map((s) => INSIDERS.reduce((a, g) => a + s[g], 0));
    const maxT = Math.max(5, ...tot);
    const yTicks = ticks(0, maxT, 3);
    const yMax = Math.max(maxT, yTicks[yTicks.length - 1]);
    const yy = (v: number) => supTop + SH - (v / yMax) * SH;
    supply = (
      <>
        {yTicks.map((v) => <line key={v} x1={L} x2={w - R} y1={yy(v)} y2={yy(v)} stroke={GRID} />)}
        {stackBands(sx, sup, INSIDERS, yy).map(({ g, d }) => (
          <path key={g} d={d} fill={COL[g]} stroke={SURFACE} strokeWidth={1} strokeLinejoin="round" />
        ))}
      </>
    );
    const nowT = tot[tot.length - 1] ?? 0;
    supAxis = (
      <>
        {yTicks.map((v) => (sup.length === 0 || Math.abs(yy(v) - yy(nowT)) > 12) && <text key={v} x={w - R + 8} y={yy(v) + 3.5} fill={AXIS} fontSize={10}>{v}%</text>)}
        {sup.length > 0 && <text x={w - R + 8} y={Math.min(yy(nowT) + 3.5, supTop + SH - 14)} fill={BRIGHT} fontSize={10.5} fontWeight={600}>{p2(nowT)}</text>}
      </>
    );
  } else {
    supTitle = 'who holds · one lane per group, each on its own scale';
    const half = bw / 2;
    supply = LANES.map((g, li) => {
      const top = supTop + li * (LANE + LANE_GAP);
      const vals = sup.map((s) => s[g]);
      // each lane runs from zero to its own peak (at least 2% of supply), so a move reads true to size
      const b = Math.max(2, ...vals) * 1.08;
      const yy = (v: number) => top + LANE - (v / b) * (LANE - 4);
      const ys = vals.map(yy);
      const d = stepPath(sx, ys, half);
      const area = `${d}L${(sx[sx.length - 1] ?? 0) + half},${top + LANE}L${(sx[0] ?? 0) - half},${top + LANE}Z`;
      return (
        <g key={g}>
          <line x1={L} x2={w - R} y1={top + LANE} y2={top + LANE} stroke={GRID} />
          {vals.length > 0 && <path d={area} fill={COL[g]} opacity={0.14} />}
          {vals.length > 0 && <path d={d} fill="none" stroke={COL[g]} strokeWidth={1.75} strokeLinejoin="round" />}
          <text x={L + 4} y={top + LANE - 5} fill={TEXT} opacity={0.75} fontSize={9.5} letterSpacing=".06em">{NAME[g].toUpperCase()}</text>
        </g>
      );
    });
    supAxis = LANES.map((g, li) => {
      const top = supTop + li * (LANE + LANE_GAP);
      const vals = sup.map((s) => s[g]);
      if (!vals.length) return null;
      const now = vals[vals.length - 1], ch = now - vals[0];
      return (
        <g key={g}>
          <text x={w - R + 8} y={top + 12} fill={BRIGHT} fontSize={10.5} fontWeight={600}>{p2(now)}</text>
          <text x={w - R + 8} y={top + 25} fill={Math.abs(ch) < 0.01 ? AXIS : ch > 0 ? BUY : SELL} fontSize={9.5}>{Math.abs(ch) < 0.01 ? 'flat' : sg(ch)}</text>
        </g>
      );
    });
  }

  // ---- hover readout
  const h = hover;
  const hm_ = h != null ? minutes[h] : null;
  const prev = h != null && h > 0 ? minutes[h - 1] : null;
  const tipLeft = h != null && xi(h) > w / 2;
  const tipMark = h != null ? marksAt.get(h) : undefined;
  const legendKeys: GroupKey[] = variant === 'insiders' ? ['launch', 'top', 'dev'] : variant === 'lanes' ? LANES : ['launch', 'top', 'dev', 'rest', 'pool'];

  return (
    <div ref={wrap} className={x.chart} tabIndex={0} onKeyDown={onKey} onBlur={() => setHover(null)}
      role="img" aria-label={`Market cap per minute, ${usd(minutes[0].mcap)} to ${usd(last.mcap)}, with who holds the supply underneath`}>
      <svg width={w} height={H} viewBox={`0 0 ${w} ${H}`} style={{ display: 'block' }}
        onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
        <defs>
          <pattern id={pid} width={7} height={7} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1={0} y1={0} x2={0} y2={7} stroke="#dbe2ea" strokeWidth={1.2} />
          </pattern>
          <linearGradient id={`${pid}-wash`} x1={0} y1={0} x2={0} y2={1}>
            <stop offset="0" stopColor={PRICE} stopOpacity={0.13} />
            <stop offset="1" stopColor={PRICE} stopOpacity={0} />
          </linearGradient>
        </defs>

        {/* price grid + axis */}
        {pTicks.map((v) => (
          <g key={v}>
            <line x1={L} x2={w - R} y1={py(v)} y2={py(v)} stroke={GRID} />
            {Math.abs(py(v) - closes[n - 1]) > 14 && <text x={w - R + 8} y={py(v) + 3.5} fill={AXIS} fontSize={10}>{usd(v)}</text>}
          </g>
        ))}
        {tIdx.map((i) => <line key={i} x1={xi(i)} x2={xi(i)} y1={priceTop} y2={axTop} stroke={GRID} />)}

        {showAth && (
          <g>
            <line x1={L} x2={w - R} y1={py(ath!)} y2={py(ath!)} stroke={AXIS} strokeDasharray="2 4" />
            <text x={L + 4} y={py(ath!) - 5} fill={MUTE} fontSize={9.5}>ath {usd(ath!)}</text>
          </g>
        )}

        {/* price */}
        {candles ? (
          minutes.map((m, i) => {
            const up = m.mcap >= m.open;
            const c = up ? BUY : SELL;
            const y1 = py(Math.max(m.open, m.mcap)), y2 = py(Math.min(m.open, m.mcap));
            return (
              <g key={m.t}>
                <line x1={xi(i)} x2={xi(i)} y1={py(m.high)} y2={py(m.low)} stroke={c} strokeWidth={1} />
                <rect x={xi(i) - barW / 2} y={y1} width={barW} height={Math.max(1, y2 - y1)} fill={c} />
              </g>
            );
          })
        ) : (
          <>
            <path d={`${linePath(xs, closes)}L${xs[n - 1]},${priceTop + PH}L${xs[0]},${priceTop + PH}Z`} fill={`url(#${pid}-wash)`} />
            <path d={linePath(xs, closes)} fill="none" stroke={PRICE} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
          </>
        )}

        {/* sales: a dot on the price where a tracked wallet sold, coloured by who */}
        {dots.map(({ mk, i, g, r }) => (
          <circle key={mk.t} cx={xi(i)} cy={candles ? py(minutes[i].high) - r - 3 : closes[i]} r={r} fill={COL[g]} stroke={SURFACE} strokeWidth={2} />
        ))}

        {/* last value */}
        <g>
          <line x1={xs[n - 1]} x2={w - R} y1={closes[n - 1]} y2={closes[n - 1]} stroke={PRICE} strokeOpacity={0.35} strokeDasharray="1 3" />
          <rect x={w - R + 2} y={closes[n - 1] - 9} width={R - 4} height={18} rx={3} fill={PRICE} />
          <text x={w - R + 8} y={closes[n - 1] + 4} fill="#0b0f14" fontSize={10.5} fontWeight={700}>{usd(last.mcap)}</text>
        </g>

        {/* volume */}
        {minutes.map((m, i) => {
          const b = vy(m.buyUsd), s = vy(m.sellUsd);
          if (b + s < 0.5) return null;
          const base = volTop + VH;
          return (
            <g key={m.t}>
              <rect x={xi(i) - barW / 2} y={base - b} width={barW} height={b} fill={BUY} opacity={0.55} />
              <rect x={xi(i) - barW / 2} y={base - b - s} width={barW} height={s} fill={SELL} opacity={0.55} />
            </g>
          );
        })}
        <text x={w - R + 8} y={volTop + 10} fill={AXIS} fontSize={9.5}>vol</text>

        {/* supply pane */}
        <text x={L} y={supTop - 9} fill={MUTE} fontSize={9.5} letterSpacing=".08em">{supTitle.toUpperCase()}</text>
        {supply}
        {supAxis}
        {k0 > 0 && (
          <text x={L + 4} y={supTop + supH / 2 + 3} fill={AXIS} fontSize={10}>before we started watching</text>
        )}
        {sinceIdx > 0 && <line x1={xi(sinceIdx) - bw / 2} x2={xi(sinceIdx) - bw / 2} y1={priceTop} y2={axTop} stroke={AXIS} strokeDasharray="2 3" />}

        {/* time axis */}
        {tIdx.map((i) => <text key={i} x={xi(i)} y={axTop + 14} fill={AXIS} fontSize={10} textAnchor="middle">{hm(minutes[i].t)}</text>)}

        {/* crosshair */}
        {h != null && (
          <g pointerEvents="none">
            <line x1={xi(h)} x2={xi(h)} y1={priceTop} y2={axTop} stroke={AXIS} />
            {!candles && <circle cx={xi(h)} cy={closes[h]} r={4} fill={PRICE} stroke={SURFACE} strokeWidth={2} />}
            <rect x={xi(h) - 22} y={axTop + 2} width={44} height={16} rx={3} fill="#222b37" />
            <text x={xi(h)} y={axTop + 14} fill={BRIGHT} fontSize={10} textAnchor="middle">{hm(minutes[h].t)}</text>
          </g>
        )}
      </svg>

      {/* one readout for every series at the hovered minute */}
      {hm_ && h != null && (
        <div className={x.tip} style={{ left: tipLeft ? undefined : xi(h) + 14, right: tipLeft ? w - xi(h) + 14 : undefined, top: priceTop + 4 }}>
          <div className={x.tipHead}><span>{hm(hm_.t)}</span><b>{usd(hm_.mcap)}</b></div>
          <div className={x.tipRow}><span>volume</span><span><span style={{ color: BUY }}>{usd(hm_.buyUsd)}</span> / <span style={{ color: SELL }}>{usd(hm_.sellUsd)}</span></span></div>
          {hm_.supply && (
            <div className={x.tipGroup}>
              {legendKeys.map((g) => {
                const v = hm_.supply![g];
                const dv = prev?.supply ? v - prev.supply[g] : 0;
                return (
                  <div key={g} className={x.tipRow}>
                    <span><i style={{ background: COL[g] }} />{NAME[g]}</span>
                    <span>{p2(v)}{Math.abs(dv) >= 0.01 && <em style={{ color: dv > 0 ? BUY : SELL }}> {sg(dv)}</em>}</span>
                  </div>
                );
              })}
            </div>
          )}
          {tipMark && (
            <div className={x.tipGroup}>
              {tipMark.sells.slice(0, 4).map((s) => (
                <div key={s.wallet} className={x.tipRow}>
                  <span><i style={{ background: COL[s.group], borderRadius: 4 }} />{s.tag ?? `${s.wallet.slice(0, 4)}…${s.wallet.slice(-4)}`} sold</span>
                  <span style={{ color: SELL }}>{p2(s.pct)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// legend for the panel header
export function FlowLegend({ variant = 'stack' }: { variant?: FlowVariant }) {
  const keys: GroupKey[] = variant === 'insiders' ? ['launch', 'top', 'dev'] : variant === 'lanes' ? LANES : ['launch', 'top', 'dev', 'rest', 'pool'];
  return (
    <span className={x.right}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
        <svg width={12} height={12} aria-hidden><circle cx={6} cy={6} r={4} fill={COL.launch} stroke={SURFACE} strokeWidth={1.5} /></svg>sale, coloured by who
      </span>
      {keys.map((g) => (
        <span key={g} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 9, height: 9, background: COL[g], display: 'inline-block' }} />{NAME[g]}
        </span>
      ))}
    </span>
  );
}

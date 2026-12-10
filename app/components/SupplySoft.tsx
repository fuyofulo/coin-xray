'use client';

// Softer takes on the two supply views the owner liked: the wallet treemap and the 1%-cell map.
// Rounded shapes, air between them, gentler colours. Shown at /lab/supply.

import type { GroupKey, Xray } from '@/lib/types';
import { dcol, groupsOf, sgn, short, squarify, walletsOf, type Resp } from './SupplyOptions';

const W = 496;
const ORDER: GroupKey[] = ['pool', 'launch', 'top', 'dev', 'rest'];
const LABEL: Record<GroupKey, string> = { pool: 'pool', launch: 'launch buyers', top: 'top 10', dev: 'dev', rest: 'everyone else' };
// softer, slightly desaturated versions of the site's group colours
const SOFT: Record<GroupKey, string> = { pool: '#4a5668', launch: '#e9bd72', top: '#ab97f2', dev: '#dde3ea', rest: '#62c6b1' };
const INK: Record<GroupKey, string> = { pool: '#e6ebf1', launch: '#2a1d06', top: '#1d1538', dev: '#12161b', rest: '#062a22' };
const SOFT_DOWN = '#f08a72';

type Box = { x: number; y: number; w: number; h: number };
type Cell = { g: GroupKey; label: string; pct: number; d15m: number | null; many: boolean; title: string };

const Head = ({ title, sub, right }: { title: string; sub?: string; right?: string }) => (
  <div style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '9px 14px', fontSize: 10.5, letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--mute)', fontWeight: 600 }}>
    <b style={{ color: 'var(--text)', fontWeight: 600 }}>{title}</b>
    {sub && <span style={{ fontWeight: 500 }}>{sub}</span>}
    {right && <span style={{ marginLeft: 'auto', fontWeight: 500 }}>{right}</span>}
  </div>
);

const Legend = () => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 10, color: 'var(--mute)', fontSize: 10.5 }}>
    {ORDER.map((k) => <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><span style={{ width: 8, height: 8, borderRadius: 8, background: SOFT[k] }} />{LABEL[k]}</span>)}
  </div>
);

// wallet boxes inside each group's box; `inner` lets a variant reserve room (a header) inside the group box
function treeCells(d: Resp, H: number, inner: (gb: Box, g: GroupKey) => Box = (b) => b) {
  const gs = groupsOf(d.xray);
  const ws = walletsOf(d.xray);
  const holders = d.xray.stats.holders ?? 0;
  const groups = squarify(gs.map((g) => ({ v: Math.max(0, g.pct), data: g })), { x: 0, y: 0, w: W, h: H });
  const cells: (Box & { data: Cell })[] = [];
  for (const gb of groups) {
    const g = gb.data;
    const mine = ws.filter((w) => w.g === g.key);
    const items = mine.map((w) => ({ v: w.pct, data: { g: g.key, label: w.tag === 'DEV' ? 'dev' : w.tag === 'BUNDLE' ? 'bundle' : `#${w.rank}`, pct: w.pct, d15m: w.d15m, many: false, title: `${short(w.address)} · ${w.pct.toFixed(2)}%` } as Cell }));
    const left = g.pct - mine.reduce((a, b) => a + b.pct, 0);
    if (g.key === 'pool') items.push({ v: g.pct, data: { g: 'pool', label: `pool · ${d.meta.dex ?? ''}`, pct: g.pct, d15m: g.d15m, many: false, title: 'the pool' } });
    else if (left > 0.05) {
      const n = g.key === 'rest' ? Math.max(0, holders - ws.length - 1) : g.key === 'launch' ? Math.max(0, (d.xray.chain?.bundle?.wallets ?? 0) - mine.length) : 0;
      items.push({ v: left, data: { g: g.key, label: g.key === 'rest' ? `${n.toLocaleString('en-US')} smaller wallets` : `${n} more`, pct: left, d15m: null, many: true, title: `${n} wallets, ${left.toFixed(1)}%` } });
    }
    cells.push(...squarify(items, inner(gb, g.key)));
  }
  return { groups, cells };
}

const shrink = (b: Box, p: number): Box => ({ x: b.x + p, y: b.y + p, w: Math.max(0, b.w - 2 * p), h: Math.max(0, b.h - 2 * p) });
const fmt = (p: number) => `${p.toFixed(p >= 10 ? 1 : 2)}%`;

// ---- treemap 1: tinted glass ---------------------------------------------------
// Each wallet a rounded tile in a see-through tint of its group colour; numbers in light text.
export function TreeTint({ d }: { d: Resp }) {
  const H = 300;
  const { cells } = treeCells(d, H);
  return (
    <div>
      <Head title="Who holds" sub="1 tile = 1 wallet" right="15m change" />
      <div style={{ padding: '0 14px 14px' }}>
        <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Every tracked wallet as a tile sized by its share of supply">
          {cells.map((c, i) => {
            const k = c.data, b = shrink(c, 2);
            const big = b.w > 46 && b.h > 34;
            return (
              <g key={i}>
                <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={Math.min(8, b.w / 3, b.h / 3)} fill={SOFT[k.g]} fillOpacity={k.many ? 0.1 : k.g === 'pool' ? 0.28 : 0.2} stroke={SOFT[k.g]} strokeOpacity={0.35}><title>{k.title}</title></rect>
                {!big && b.w > 70 && b.h >= 16 && <text x={b.x + 8} y={b.y + b.h / 2 + 3.5} fill={SOFT[k.g]} fontSize={10}>{k.label} <tspan fill="var(--bright)" fontWeight={600}>{fmt(k.pct)}</tspan></text>}
                {big && <text x={b.x + 9} y={b.y + 16} fill={SOFT[k.g]} fontSize={10}>{k.label}</text>}
                {big && <text x={b.x + 9} y={b.y + 31} fill="var(--bright)" fontSize={12.5} fontWeight={600}>{fmt(k.pct)}</text>}
                {big && b.h > 48 && k.d15m != null && Math.abs(k.d15m) >= 0.05 && <text x={b.x + 9} y={b.y + 45} fill={k.d15m < 0 ? SOFT_DOWN : '#7cbcf5'} fontSize={10}>{sgn(k.d15m, 2)}</text>}
              </g>
            );
          })}
        </svg>
        <Legend />
      </div>
    </div>
  );
}

// ---- treemap 2: pastel ------------------------------------------------------------
// Solid soft colours with round corners and air between tiles; the crowd is one calm block.
export function TreePastel({ d }: { d: Resp }) {
  const H = 300;
  const { cells } = treeCells(d, H);
  return (
    <div>
      <Head title="Who holds" sub="1 tile = 1 wallet" right="15m change" />
      <div style={{ padding: '0 14px 14px' }}>
        <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Every tracked wallet as a tile sized by its share of supply">
          <defs>
            {ORDER.map((k) => (
              <linearGradient key={k} id={`pg-${k}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={SOFT[k]} stopOpacity={0.95} />
                <stop offset="1" stopColor={SOFT[k]} stopOpacity={0.78} />
              </linearGradient>
            ))}
          </defs>
          {cells.map((c, i) => {
            const k = c.data, b = shrink(c, 2.5);
            const big = b.w > 46 && b.h > 34;
            const ink = INK[k.g];
            return (
              <g key={i}>
                <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={Math.min(10, b.w / 3, b.h / 3)} fill={`url(#pg-${k.g})`} opacity={k.many && k.g !== 'rest' ? 0.5 : 1}><title>{k.title}</title></rect>
                {!big && b.w > 70 && b.h >= 16 && <text x={b.x + 8} y={b.y + b.h / 2 + 3.5} fill={ink} fontSize={10}>{k.label} <tspan fontWeight={600}>{fmt(k.pct)}</tspan></text>}
                {big && <text x={b.x + 10} y={b.y + 17} fill={ink} fontSize={10} opacity={0.7}>{k.label}</text>}
                {big && <text x={b.x + 10} y={b.y + 32} fill={ink} fontSize={12.5} fontWeight={600}>{fmt(k.pct)}</text>}
                {big && b.h > 48 && k.d15m != null && Math.abs(k.d15m) >= 0.05 && (
                  <g>
                    <rect x={b.x + 8} y={b.y + 37} width={38} height={13} rx={6.5} fill="#07090c" fillOpacity={0.55} />
                    <text x={b.x + 27} y={b.y + 47} textAnchor="middle" fill={k.d15m < 0 ? SOFT_DOWN : '#7cbcf5'} fontSize={9.5}>{sgn(k.d15m, 2)}</text>
                  </g>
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

// ---- treemap 3: grouped --------------------------------------------------------------
// Each group is a soft tray with its name and total; its wallets sit inside as tiles.
export function TreeGrouped({ d }: { d: Resp }) {
  const H = 320;
  const HEAD = 22, P = 5;
  const inner = (gb: Box): Box => {
    const tray = shrink(gb, 2);
    const hasHead = tray.h > 60 && tray.w > 60;
    return { x: tray.x + P, y: tray.y + (hasHead ? HEAD : P), w: Math.max(0, tray.w - 2 * P), h: Math.max(0, tray.h - (hasHead ? HEAD : P) - P) };
  };
  const { groups, cells } = treeCells(d, H, inner);
  return (
    <div>
      <Head title="Who holds" sub="by group, then wallet" right="15m change" />
      <div style={{ padding: '0 14px 14px' }}>
        <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Supply by group, each group split into its wallets">
          {groups.map((gb) => {
            const g = gb.data, t = shrink(gb, 2);
            const hasHead = t.h > 60 && t.w > 60;
            return (
              <g key={g.key}>
                <rect x={t.x} y={t.y} width={t.w} height={t.h} rx={10} fill={SOFT[g.key]} fillOpacity={0.09} />
                {hasHead && (() => {
                  const name = LABEL[g.key], pc = `${g.pct.toFixed(1)}%`, ch = Math.abs(g.d15m) >= 0.05 ? ` ${sgn(g.d15m)}` : '';
                  const fits = (str: string) => str.length * 6.4 + 18 <= t.w;
                  const shortName = g.key === 'launch' ? 'launch' : name;
                  const [nm, chg] = fits(`${name} ${pc}${ch}`) ? [name, ch] : fits(`${shortName} ${pc}${ch}`) ? [shortName, ch] : fits(`${shortName} ${pc}`) ? [shortName, ''] : ['', ''];
                  return <text x={t.x + 9} y={t.y + 15} fill={SOFT[g.key]} fontSize={10.5}>{nm && `${nm} `}<tspan fill="var(--bright)" fontWeight={600}>{pc}</tspan>{chg && <tspan fill={g.d15m < 0 ? SOFT_DOWN : '#7cbcf5'}>{chg}</tspan>}</text>;
                })()}
              </g>
            );
          })}
          {cells.map((c, i) => {
            const k = c.data, b = shrink(c, 1.5);
            if (k.g === 'pool' || (k.g === 'rest' && k.many)) {
              return <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} rx={7} fill={SOFT[k.g]} fillOpacity={k.g === 'pool' ? 0.16 : 0.12}><title>{k.title}</title></rect>;
            }
            const big = b.w > 40 && b.h > 30;
            return (
              <g key={i}>
                <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={Math.min(7, b.w / 3, b.h / 3)} fill={SOFT[k.g]} fillOpacity={k.many ? 0.25 : 0.85}><title>{k.title}</title></rect>
                {!big && b.w > 64 && b.h >= 15 && <text x={b.x + 7} y={b.y + b.h / 2 + 3.5} fill={INK[k.g]} fontSize={9.5}>{k.label} <tspan fontWeight={600}>{fmt(k.pct)}</tspan></text>}
                {big && <text x={b.x + 7} y={b.y + 14} fill={INK[k.g]} fontSize={9.5} opacity={0.7}>{k.label}</text>}
                {big && <text x={b.x + 7} y={b.y + 27} fill={INK[k.g]} fontSize={11.5} fontWeight={600}>{fmt(k.pct)}</text>}
                {big && b.h > 42 && k.d15m != null && Math.abs(k.d15m) >= 0.05 && <text x={b.x + 7} y={b.y + 39} fill="#9a2a14" fontSize={9.5} fontWeight={600}>{sgn(k.d15m, 2)}</text>}
              </g>
            );
          })}
          {groups.filter((gb) => gb.data.key === 'rest').map((gb) => {
            const b = inner(gb);
            const n = Math.max(0, (d.xray.stats.holders ?? 0) - walletsOf(d.xray).length - 1);
            return <text key="rest" x={b.x + b.w / 2} y={b.y + b.h / 2} textAnchor="middle" fill={SOFT.rest} fontSize={10.5} opacity={0.85}>{n.toLocaleString('en-US')} smaller wallets</text>;
          })}
        </svg>
      </div>
    </div>
  );
}

// ---- 1% cells --------------------------------------------------------------------------
// 100 cells by largest remainder; cells that changed hands in 15 min are marked with the giver's colour.
function hundred(x: Xray) {
  const gs = groupsOf(x);
  const base = gs.map((g) => Math.floor(Math.max(0, g.pct)));
  let left = 100 - base.reduce((a, b) => a + b, 0);
  gs.map((g, i) => ({ i, r: Math.max(0, g.pct) - base[i] })).sort((a, b) => b.r - a.r).forEach(({ i }) => { if (left > 0) { base[i]++; left--; } });
  const got = new Map<GroupKey, { from: GroupKey; n: number }[]>();
  for (const f of x.flows15m) { const n = Math.round(f.pct); if (n > 0) got.set(f.to, [...(got.get(f.to) ?? []), { from: f.from, n }]); }
  const cells: { g: GroupKey; from: GroupKey | null }[] = [];
  gs.forEach((g, gi) => {
    const rs = (got.get(g.key) ?? []).map((r) => ({ ...r }));
    for (let c = 0; c < base[gi]; c++) {
      const r = rs[0];
      cells.push({ g: g.key, from: r ? r.from : null });
      if (r && --r.n <= 0) rs.shift();
    }
  });
  return { gs, base, cells };
}

// group list, without table lines: colour dot, name with one fact, numbers
function SoftRows({ d }: { d: Resp }) {
  const { xray, meta } = d;
  const gs = groupsOf(xray);
  const c = xray.chain;
  const sub: Record<GroupKey, string> = {
    pool: meta.dex ?? 'pool',
    launch: c?.bundle ? `${c.bundle.wallets} wallets · bought ${c.bundle.boughtPct.toFixed(1)}%` : 'first buyers',
    top: c?.top10 ? `${c.top10.sellers15m} selling` : '10 wallets',
    dev: c?.dev?.boughtPct != null ? `bought ${c.dev.boughtPct.toFixed(1)}%` : 'creator',
    rest: xray.stats.holders != null ? `${xray.stats.holders.toLocaleString('en-US')} holders` : '',
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: '1 1 200px' }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 44px 44px', gap: 8, color: 'var(--dim)', fontSize: 10, padding: '0 0 4px 16px' }}>
        <span /><span style={{ textAlign: 'right' }}>now</span><span style={{ textAlign: 'right' }}>15m</span>
      </div>
      {gs.map((g) => (
        <div key={g.key} style={{ display: 'grid', gridTemplateColumns: '8px 1fr 44px 44px', gap: 8, alignItems: 'center', padding: '5px 0' }}>
          <span style={{ width: 8, height: 8, borderRadius: 8, background: SOFT[g.key] }} />
          <span style={{ minWidth: 0, lineHeight: 1.25 }}>
            <span style={{ color: 'var(--text)' }}>{LABEL[g.key]}</span>
            <span style={{ display: 'block', color: 'var(--dim)', fontSize: 10, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{sub[g.key]}</span>
          </span>
          <span style={{ textAlign: 'right', color: 'var(--bright)' }}>{g.pct.toFixed(1)}</span>
          <span style={{ textAlign: 'right', color: dcol(g.d15m) }}>{sgn(g.d15m)}</span>
        </div>
      ))}
    </div>
  );
}

// ---- cells 1: dots ----------------------------------------------------------------------
export function CellsDots({ d }: { d: Resp }) {
  const { cells } = hundred(d.xray);
  const S = 20, R = 7.2;
  return (
    <div>
      <Head title="Who holds" sub="1 dot = 1% of supply" right="ring = changed hands · 15m" />
      <div style={{ padding: '0 14px 14px', display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'flex-start' }}>
        <svg width={S * 10} height={S * 10} viewBox={`0 0 ${S * 10} ${S * 10}`} style={{ flex: 'none', maxWidth: '100%' }} role="img" aria-label="100 dots, one per percent of supply, coloured by group">
          {cells.map((c, i) => {
            const cx = (i % 10) * S + S / 2, cy = Math.floor(i / 10) * S + S / 2;
            return c.from
              ? <g key={i}><circle cx={cx} cy={cy} r={R} fill={SOFT[c.g]} fillOpacity={0.35} /><circle cx={cx} cy={cy} r={R - 1} fill="none" stroke={SOFT[c.from]} strokeWidth={2} /></g>
              : <circle key={i} cx={cx} cy={cy} r={R} fill={SOFT[c.g]} fillOpacity={c.g === 'pool' ? 0.6 : 0.9} />;
          })}
        </svg>
        <SoftRows d={d} />
      </div>
    </div>
  );
}

// ---- cells 2: rounded tiles ----------------------------------------------------------------
export function CellsRounded({ d }: { d: Resp }) {
  const { cells } = hundred(d.xray);
  const S = 20, G = 3;
  return (
    <div>
      <Head title="Who holds" sub="1 tile = 1% of supply" right="faded = changed hands · 15m" />
      <div style={{ padding: '0 14px 14px', display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'flex-start' }}>
        <svg width={S * 10} height={S * 10} viewBox={`0 0 ${S * 10} ${S * 10}`} style={{ flex: 'none', maxWidth: '100%' }} role="img" aria-label="100 tiles, one per percent of supply, coloured by group">
          {cells.map((c, i) => {
            const x = (i % 10) * S + G / 2, y = Math.floor(i / 10) * S + G / 2, s = S - G;
            return (
              <g key={i}>
                <rect x={x} y={y} width={s} height={s} rx={5} fill={SOFT[c.g]} fillOpacity={c.from ? 0.3 : c.g === 'pool' ? 0.55 : 0.85} />
                {c.from && <circle cx={x + s / 2} cy={y + s / 2} r={3} fill={SOFT[c.from]} />}
              </g>
            );
          })}
        </svg>
        <SoftRows d={d} />
      </div>
    </div>
  );
}

// ---- cells 3: one row of dots per group ----------------------------------------------------
// Same 1 dot = 1%, but each group gets its own line, so the groups read like a list.
export function CellsRows({ d }: { d: Resp }) {
  const { gs, base } = hundred(d.xray);
  const flows = d.xray.flows15m;
  const PER = 25, S = 10, R = 3.9;
  return (
    <div>
      <Head title="Who holds" sub="1 dot = 1% of supply" right="15m change" />
      <div style={{ padding: '2px 14px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {gs.map((g, gi) => {
          const n = base[gi];
          const lost = Math.round(flows.filter((f) => f.from === g.key).reduce((a, f) => a + f.pct, 0));
          const rows = Math.max(1, Math.ceil((n + lost) / PER));
          return (
            <div key={g.key} style={{ display: 'grid', gridTemplateColumns: '110px 1fr 46px 46px', gap: 10, alignItems: 'center' }}>
              <span style={{ color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{LABEL[g.key]}</span>
              <svg width={PER * S} height={rows * S} viewBox={`0 0 ${PER * S} ${rows * S}`} style={{ maxWidth: '100%' }}>
                {Array.from({ length: n + lost }, (_, i) => {
                  const cx = (i % PER) * S + S / 2, cy = Math.floor(i / PER) * S + S / 2;
                  return i < n
                    ? <circle key={i} cx={cx} cy={cy} r={R} fill={SOFT[g.key]} fillOpacity={g.key === 'pool' ? 0.65 : 0.9} />
                    : <circle key={i} cx={cx} cy={cy} r={R - 0.6} fill="none" stroke={SOFT[g.key]} strokeOpacity={0.6} strokeDasharray="2 1.6" />;
                })}
              </svg>
              <span style={{ textAlign: 'right', color: 'var(--bright)' }}>{g.pct.toFixed(1)}%</span>
              <span style={{ textAlign: 'right', color: dcol(g.d15m) }}>{sgn(g.d15m)}</span>
            </div>
          );
        })}
        <div style={{ color: 'var(--dim)', fontSize: 10.5 }}>dashed dots = the share a group let go in the last 15 minutes</div>
      </div>
    </div>
  );
}

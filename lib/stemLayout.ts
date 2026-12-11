// Stem layout for the price chart: every big buy or sale gets a stem from the price
// (down = sold, up = bought) ending in a head and a label. Nothing may overlap:
// no label, head or stem touches another, and no label or head sits on the price line.
//
// 0. One group's moves on the same side within groupPx become one move at the biggest of them,
//    so no group is named twice in labels next to each other.
// 1. Stems closer than clusterPx on the same side become one stem whose label lists each group.
// 2. Biggest first, each stem tries every length (shortest first) and both sides of the stem
//    for its label, and takes the first spot that is clear.
// 3. A stem with no clear spot is folded into a same-side neighbour within foldPx, and all is laid
//    out again. The caller can also widen the price scale and retry before that (see PriceChart).
// 4. A stem that still has no spot keeps a shorter label: for one group the % only (the head colour
//    says who); for several groups one line of colour bars and %s (compact), never one % in one
//    colour for a move several groups made. Failing that,
//    then just its head. A move is never dropped unless not even a bare head fits anywhere.

export type Side = 'buy' | 'sell';
export type Box = { x0: number; x1: number; y0: number; y1: number };
export type StemEv = { i: number; x: number; y: number; side: Side; g: string; pct: number };
export type Line = { g: string; pct: number };
export type Stem = {
  i: number; x: number; y0: number; y1: number; side: Side; g: string; pct: number;
  lines: Line[]; more: Line | null; // more: the folded remainder, g = '' and pct summed
  label: Box | null; short: boolean; compact: boolean; right: boolean; head: Box; stem: Box;
};
export type StemOpts = {
  left: number; right: number; top: number; bottom: number; // plot area
  xs: number[]; ys: number[]; // the price line
  obstacles: Box[]; // things already drawn (last-value pill, ath label)
  lineW: (l: Line, side: Side, multi: boolean) => number; // label line width in px
  moreW: (l: Line, side: Side) => number;
  shortW: (pct: number, side: Side) => number; // the short label: the % only
  compactW: (lines: Line[], side: Side) => number; // one line: a colour bar and the % per group
  lineH?: number; clusterPx?: number; maxLines?: number; foldPx?: number; groupPx?: number;
};

const GAP_X = 4, GAP_Y = 2, HEAD = 5;
export const boxesHit = (a: Box, b: Box, gx = GAP_X, gy = GAP_Y) =>
  a.x0 < b.x1 + gx && b.x0 < a.x1 + gx && a.y0 < b.y1 + gy && b.y0 < a.y1 + gy;

// does the price polyline pass through (a padded) box?
export function lineHits(b: Box, xs: number[], ys: number[], pad = 3): boolean {
  const x0 = b.x0 - pad, x1 = b.x1 + pad, y0 = b.y0 - pad, y1 = b.y1 + pad;
  for (let k = 0; k + 1 < xs.length; k++) {
    const ax = xs[k], bx = xs[k + 1];
    if (bx < x0 || ax > x1) continue;
    const ay = ys[k], by = ys[k + 1];
    const cx0 = Math.max(ax, x0), cx1 = Math.min(bx, x1);
    const t0 = bx === ax ? 0 : (cx0 - ax) / (bx - ax), t1 = bx === ax ? 1 : (cx1 - ax) / (bx - ax);
    const ya = ay + (by - ay) * t0, yb = ay + (by - ay) * t1;
    if (Math.max(ya, yb) >= y0 && Math.min(ya, yb) <= y1) return true;
  }
  if (xs.length === 1) return xs[0] >= x0 && xs[0] <= x1 && ys[0] >= y0 && ys[0] <= y1;
  return false;
}

/** Same group, same side, within px: one move at the biggest, holding the summed share. */
export function mergeGroups(evs: StemEv[], px: number): StemEv[] {
  const left = [...evs].sort((a, b) => b.pct - a.pct);
  const out: StemEv[] = [];
  while (left.length) {
    const big = left.shift()!;
    let pct = big.pct;
    for (let k = left.length - 1; k >= 0; k--) {
      const e = left[k];
      if (e.side === big.side && e.g === big.g && Math.abs(e.x - big.x) <= px) { pct += e.pct; left.splice(k, 1); }
    }
    out.push({ ...big, pct });
  }
  return out.sort((a, b) => a.x - b.x);
}

type Cluster = { i: number; x: number; y: number; side: Side; evs: StemEv[] };

function cluster(evs: StemEv[], px: number): Cluster[] {
  const out: Cluster[] = [];
  const open: Partial<Record<Side, Cluster & { lastX: number }>> = {};
  for (const e of [...evs].sort((a, b) => a.x - b.x)) {
    const c = open[e.side];
    if (c && e.x - c.lastX <= px) { c.evs.push(e); c.lastX = e.x; continue; }
    const n = { i: e.i, x: e.x, y: e.y, side: e.side, evs: [e], lastX: e.x };
    open[e.side] = n;
    out.push(n);
  }
  // anchor each stem at its biggest move
  for (const c of out) {
    const big = c.evs.reduce((a, b) => (b.pct > a.pct ? b : a));
    c.i = big.i; c.x = big.x; c.y = big.y;
  }
  return out;
}

const anchor = (c: Cluster) => {
  const big = c.evs.reduce((a, b) => (b.pct > a.pct ? b : a));
  c.i = big.i; c.x = big.x; c.y = big.y;
};
/** Stems on the same side that name a common group and stand within px become one. */
function joinShared(cs: Cluster[], px: number): Cluster[] {
  for (;;) {
    let pair: [number, number] | null = null;
    for (let a = 0; a < cs.length && !pair; a++) for (let b = a + 1; b < cs.length; b++) {
      if (cs[a].side !== cs[b].side || Math.abs(cs[a].x - cs[b].x) > px) continue;
      if (cs[a].evs.some((e) => cs[b].evs.some((f) => f.g === e.g))) { pair = [a, b]; break; }
    }
    if (!pair) return cs;
    const [a, b] = pair;
    cs[a].evs.push(...cs[b].evs);
    anchor(cs[a]);
    cs = cs.filter((_, j) => j !== b);
  }
}

function linesOf(c: Cluster, maxLines: number) {
  const by = new Map<string, number>();
  for (const e of c.evs) by.set(e.g, (by.get(e.g) ?? 0) + e.pct);
  const all = [...by].map(([g, pct]) => ({ g, pct })).sort((a, b) => b.pct - a.pct);
  if (all.length <= maxLines) return { lines: all, more: null as Line | null };
  const keep = all.slice(0, maxLines - 1);
  const rest = all.slice(maxLines - 1);
  return { lines: keep, more: { g: '', pct: rest.reduce((s, l) => s + l.pct, 0) } };
}

function tryPlace(cs: Cluster[], o: Required<StemOpts>, degrade: boolean): { stems: (Stem | null)[]; failed: number[] } {
  const obs = o.obstacles;
  const order = cs.map((c, k) => k).sort((a, b) => tot(cs[b]) - tot(cs[a]));
  const mid = (o.left + o.right) / 2;
  const minLen = (c: Cluster) => Math.max(18, Math.min(48, 14 + tot(c) * 8));
  const geom = (c: Cluster, len: number) => {
    const y1 = c.y + (c.side === 'sell' ? 1 : -1) * len;
    return {
      y1, ok: y1 >= o.top + HEAD && y1 <= o.bottom - HEAD,
      head: { x0: c.x - HEAD, x1: c.x + HEAD, y0: y1 - HEAD, y1: y1 + HEAD } as Box,
      body: { x0: c.x - 1.5, x1: c.x + 1.5, y0: Math.min(c.y, y1) + 3, y1: Math.max(c.y, y1) } as Box,
    };
  };
  // 1. every stem first reserves its shortest clear stem and head, so later labels leave room for it
  const reserve: ({ head: Box; body: Box; y1: number } | null)[] = cs.map(() => null);
  for (const k of order) {
    const c = cs[k];
    for (let len = minLen(c); ; len += 3) {
      const g = geom(c, len);
      if (!g.ok) break;
      if (lineHits(g.head, o.xs, o.ys, 1)) continue;
      if (obs.some((p) => boxesHit(p, g.head) || boxesHit(p, g.body, 0, 0))) continue;
      if (reserve.some((r) => r && (boxesHit(r.head, g.head) || boxesHit(r.body, g.head, 2, 0) || boxesHit(r.head, g.body, 2, 0)))) continue;
      reserve[k] = g;
      break;
    }
  }
  // 2. biggest first, the full label at the shortest clear length, on either side
  const placed: Box[] = [...obs]; // obstacles first, then labels and heads
  const stemsPlaced: Box[] = [];
  const res: (Stem | null)[] = cs.map(() => null);
  const failed: number[] = [];
  const done = new Set<number>();
  const othersHit = (k: number, b: Box, gx: number, gy: number) =>
    reserve.some((r, j) => r && j !== k && !done.has(j) && (boxesHit(r.head, b, gx, gy) || boxesHit(r.body, b, 2, 0)));
  for (const k of order) {
    const c = cs[k];
    const { lines, more } = linesOf(c, o.maxLines);
    const multi = lines.length + (more ? 1 : 0) > 1;
    const pct = tot(c);
    const full = { w: Math.max(...lines.map((l) => o.lineW(l, c.side, multi)), more ? o.moreW(more, c.side) : 0), h: (lines.length + (more ? 1 : 0)) * o.lineH, short: false, compact: false };
    const all = more ? [...lines, more] : lines;
    const fallback = multi
      ? { w: o.compactW(all, c.side), h: o.lineH, short: false, compact: true }
      : { w: o.shortW(pct, c.side), h: o.lineH, short: true, compact: false };
    const modes = degrade ? [full, fallback] : [full];
    const sides = c.x < mid ? [true, false] : [false, true];
    const base = (g: { y1: number; head: Box; body: Box }) => ({ i: c.i, x: c.x, y0: c.y, y1: g.y1, side: c.side, g: lines[0].g, pct, lines, more, head: g.head, stem: g.body });
    let got: Stem | null = null;
    for (const mode of modes) {
      for (let len = minLen(c); !got; len += 3) {
        const g = geom(c, len);
        if (!g.ok) break;
        if (lineHits(g.head, o.xs, o.ys, 1)) continue;
        if (placed.some((p, j) => boxesHit(p, g.head) || boxesHit(p, g.body, j < obs.length ? 0 : 2, 0))) continue;
        if (stemsPlaced.some((s) => boxesHit(s, g.head, 2, 0))) continue;
        if (othersHit(k, g.head, GAP_X, GAP_Y) || othersHit(k, g.body, 2, 0)) continue;
        for (const right of sides) {
          const y0 = c.side === 'sell' ? g.y1 - o.lineH / 2 : g.y1 + o.lineH / 2 - mode.h;
          const label: Box = right ? { x0: c.x + 8, x1: c.x + 8 + mode.w, y0, y1: y0 + mode.h } : { x0: c.x - 8 - mode.w, x1: c.x - 8, y0, y1: y0 + mode.h };
          if (label.x0 < o.left || label.x1 > o.right || label.y0 < o.top || label.y1 > o.bottom) continue;
          if (lineHits(label, o.xs, o.ys)) continue;
          if (placed.some((p) => boxesHit(p, label))) continue;
          if (stemsPlaced.some((s) => boxesHit(s, label, 2, 0))) continue;
          if (othersHit(k, label, GAP_X, GAP_Y)) continue;
          got = { ...base(g), label, short: mode.short, compact: mode.compact, right };
          break;
        }
      }
      if (got) break;
    }
    // 3. no room for any label: the reserved bare stem and head, which nothing else was allowed to touch
    if (!got && degrade && reserve[k]) got = { ...base(reserve[k]!), label: null, short: true, compact: false, right: true };
    if (!got) { failed.push(k); continue; }
    if (got.label) placed.push(got.label);
    placed.push(got.head);
    stemsPlaced.push(got.stem);
    done.add(k);
    res[k] = got;
  }
  return { stems: res, failed };
}
const tot = (c: Cluster) => c.evs.reduce((s, e) => s + e.pct, 0);

/** Lay out stems. fold=false: one plain pass that reports failures (the caller may widen the scale first). */
export function layoutStems(evs: StemEv[], opts: StemOpts, fold = true): { stems: Stem[]; failed: number } {
  const o: Required<StemOpts> = { lineH: 12, clusterPx: 14, maxLines: 4, foldPx: 60, groupPx: 80, ...opts };
  let cs = joinShared(cluster(mergeGroups(evs, o.groupPx), o.clusterPx), o.groupPx);
  const done = (r: { stems: (Stem | null)[]; failed: number[] }) => ({ stems: r.stems.filter((s): s is Stem => !!s), failed: r.failed.length });
  for (;;) {
    const r = tryPlace(cs, o, false);
    if (!r.failed.length || !fold) return done(r);
    // fold a failing stem into a same-side neighbour close enough that they belong together
    let pick: [number, number] | null = null;
    for (const f of r.failed) {
      for (let k = 0; k < cs.length; k++) {
        if (k === f || cs[k].side !== cs[f].side) continue;
        const d = Math.abs(cs[k].x - cs[f].x);
        if (d <= o.foldPx && (!pick || d < Math.abs(cs[pick[1]].x - cs[pick[0]].x))) pick = [f, k];
      }
    }
    if (!pick) return done(tryPlace(cs, o, true)); // nothing close: short labels, then bare heads
    const [f, k] = pick;
    const into = cs[k];
    into.evs.push(...cs[f].evs);
    anchor(into);
    cs = joinShared(cs.filter((_, j) => j !== f), o.groupPx);
  }
}

// Price-scale padding (share of the price range) below and above the line, widest last.
// Sold stems hang down and bought stems rise, so the room they need is under and over the line.
export const STEM_PADS: { lo: number; hi: number }[] = [
  { lo: 0.22, hi: 0.14 }, { lo: 0.4, hi: 0.25 }, { lo: 0.65, hi: 0.4 }, { lo: 1, hi: 0.6 },
];

/** Try each scale padding with no folding; on the widest, fold and fall back as needed. */
export function fitStems(build: (pad: { lo: number; hi: number }) => { evs: StemEv[]; o: StemOpts }) {
  for (let k = 0; k < STEM_PADS.length; k++) {
    const last = k === STEM_PADS.length - 1;
    const { evs, o } = build(STEM_PADS[k]);
    const r = layoutStems(evs, o, last);
    if (!r.failed || last) return { ...r, pad: STEM_PADS[k] };
  }
  throw new Error('unreachable');
}

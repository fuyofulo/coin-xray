import { describe, expect, it } from 'vitest';
import { boxesHit, fitStems, layoutStems, lineHits, STEM_PADS, type StemEv, type StemOpts } from './stemLayout';

// small seeded random, so a failure can be replayed
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

export function chartFor(seed: number, width = 880, n = 180, pad = STEM_PADS[0]) {
  const r = rng(seed);
  const left = 10, right = width - 70, top = 14, bottom = 14 + 236;
  const xs: number[] = [], vs: number[] = [];
  let v = 0.5;
  for (let i = 0; i < n; i++) {
    v += (r() - 0.5) * 0.08 + (r() < 0.03 ? (r() - 0.6) * 0.4 : 0);
    v = Math.min(0.95, Math.max(0.05, v));
    xs.push(left + ((i + 0.5) * (right - left)) / n);
    vs.push(v);
  }
  // the price scale as the chart draws it: the range plus padding under and over the line
  const vlo = Math.min(...vs), vhi = Math.max(...vs), span = vhi - vlo || 0.1;
  const lo = vlo - span * pad.lo, hi = vhi + span * pad.hi;
  const ys = vs.map((x) => top + (bottom - top) * (1 - (x - lo) / (hi - lo)));
  const groups = ['launch', 'top', 'dev', 'rest'];
  const evs: StemEv[] = [];
  const k = Math.floor(r() * 30);
  for (let j = 0; j < k; j++) {
    const i = Math.floor(r() * n);
    evs.push({ i, x: xs[i], y: ys[i], side: r() < 0.7 ? 'sell' : 'buy', g: groups[Math.floor(r() * 4)], pct: 0.5 + r() * r() * 6 });
  }
  const o: StemOpts = {
    left, right: right - 4, top, bottom, xs, ys,
    obstacles: [{ x0: right, x1: width, y0: ys[n - 1] - 10, y1: ys[n - 1] + 10 }],
    lineW: (l, _s, multi) => (l.g.length + 7) * 6.1 + (multi ? 11 : 0),
    moreW: () => 13 * 6.1,
    shortW: () => 6 * 6.1,
    compactW: (ls) => ls.reduce((w, l) => w + 9 + `−${l.pct.toFixed(1)}%`.length * 6.1, 0),
  };
  return { evs, o };
}

describe('stem layout', () => {
  it('never overlaps, on 3,000 random charts and three widths', () => {
    let drawn = 0, moves = 0;
    for (let seed = 1; seed <= 1000; seed++) {
      for (const width of [480, 880, 1200]) {
        const { stems, pad } = fitStems((p) => chartFor(seed, width, 180, p));
        const { evs, o } = chartFor(seed, width, 180, pad);
        moves += evs.length; drawn += stems.reduce((s, x) => s + x.lines.length + (x.more ? 1 : 0), 0);
        for (const s of stems) {
          expect(lineHits(s.head, o.xs, o.ys, 1)).toBe(false);
          expect(s.side === 'sell' ? s.y1 > s.y0 : s.y1 < s.y0).toBe(true);
          for (const ob of o.obstacles) expect(boxesHit(ob, s.head)).toBe(false);
          if (!s.label) continue;
          // inside the plot, off the price line
          expect(s.label.x0).toBeGreaterThanOrEqual(o.left);
          expect(s.label.x1).toBeLessThanOrEqual(o.right);
          expect(s.label.y0).toBeGreaterThanOrEqual(o.top);
          expect(s.label.y1).toBeLessThanOrEqual(o.bottom);
          expect(lineHits(s.label, o.xs, o.ys)).toBe(false);
          for (const ob of o.obstacles) expect(boxesHit(ob, s.label)).toBe(false);
        }
        for (let a = 0; a < stems.length; a++) {
          for (let b = 0; b < stems.length; b++) {
            if (a === b) continue;
            const A = stems[a], B = stems[b];
            expect(boxesHit(A.head, B.head)).toBe(false);
            expect(boxesHit(A.head, B.stem, 2, 0)).toBe(false);
            if (!A.label) continue;
            expect(boxesHit(A.label, B.head), `seed ${seed} w ${width}`).toBe(false);
            expect(boxesHit(A.label, B.stem, 2, 0)).toBe(false);
            if (B.label) expect(boxesHit(A.label, B.label)).toBe(false);
          }
        }
      }
    }
    expect(moves).toBeGreaterThan(10_000);
    expect(drawn).toBeGreaterThan(0);
  }, 60_000);

  it('shows every move (own stem or folded) on charts with up to 12 moves', () => {
    let folds = 0, widened = 0, charts = 0, short = 0, bare = 0, stemsN = 0;
    for (let seed = 1; seed <= 1000; seed++) {
      const total = chartFor(seed).evs.slice(0, 12).reduce((s, e) => s + e.pct, 0);
      const { stems, pad } = fitStems((p) => { const c = chartFor(seed, 880, 180, p); return { evs: c.evs.slice(0, 12), o: c.o }; });
      if (pad !== STEM_PADS[0]) widened++;
      const shown = stems.reduce((s, x) => s + x.pct, 0);
      stemsN += stems.length;
      short += stems.filter((x) => x.label && x.short).length;
      bare += stems.filter((x) => !x.label).length;
      expect(shown, `seed ${seed}`).toBeCloseTo(total, 6);
      const c0 = chartFor(seed);
      if (layoutStems(c0.evs.slice(0, 12), c0.o, false).failed) folds++;
      charts++;
    }
    console.log(`charts with a clash at the first scale: ${folds} of ${charts}, widened: ${widened}; stems ${stemsN}, short labels ${short}, bare heads ${bare}`);
  }, 30_000);

  it('keeps a lone move as its own stem with one line', () => {
    const { o } = chartFor(7);
    const { stems } = layoutStems([{ i: 90, x: o.xs[90], y: o.ys[90], side: 'sell', g: 'top', pct: 3 }], o);
    expect(stems).toHaveLength(1);
    expect(stems[0].lines).toEqual([{ g: 'top', pct: 3 }]);
  });

  it('joins moves a few pixels apart into one stem that lists each group', () => {
    const { o } = chartFor(7);
    const evs: StemEv[] = [
      { i: 100, x: o.xs[100], y: o.ys[100], side: 'sell', g: 'top', pct: 2 },
      { i: 101, x: o.xs[101], y: o.ys[101], side: 'sell', g: 'launch', pct: 0.7 },
    ];
    const { stems } = layoutStems(evs, o);
    expect(stems).toHaveLength(1);
    expect(stems[0].lines.map((l) => l.g)).toEqual(['top', 'launch']);
    expect(stems[0].i).toBe(100);
  });

  it('names a group once among stems next to each other (example coin case)', () => {
    const { o } = chartFor(7);
    const ev = (i: number, g: string, pct: number): StemEv => ({ i, x: o.xs[i], y: o.ys[i], side: 'sell', g, pct });
    // launch buyers sell 1.2% at minute 140, then 0.74% at 152 next to a top-10 sale of 2%
    const { stems } = layoutStems([ev(140, 'launch', 1.2), ev(151, 'top', 2), ev(152, 'launch', 0.74)], o);
    const named = stems.flatMap((s) => s.lines.map((l) => l.g));
    expect(named.filter((g) => g === 'launch')).toHaveLength(1);
    const launch = stems.find((s) => s.lines.some((l) => l.g === 'launch'))!;
    expect(launch.lines.find((l) => l.g === 'launch')!.pct).toBeCloseTo(1.94, 6);
  });

  it('never names one group twice on stems close together, on 1,000 random charts', () => {
    for (let seed = 1; seed <= 1000; seed++) {
      const { stems } = fitStems((p) => chartFor(seed, 880, 180, p));
      for (let a = 0; a < stems.length; a++) for (let b = a + 1; b < stems.length; b++) {
        const A = stems[a], B = stems[b];
        if (A.side !== B.side || !A.label || !B.label) continue;
        const shared = A.lines.some((l) => B.lines.some((m) => m.g === l.g));
        if (shared) expect(Math.abs(A.x - B.x), `seed ${seed}`).toBeGreaterThan(50);
      }
    }
  }, 30_000);

  it('never shows one % in one colour for a move several groups made', () => {
    let compact = 0;
    for (let seed = 1; seed <= 1000; seed++) {
      for (const width of [480, 880]) {
        const { stems } = fitStems((p) => chartFor(seed, width, 180, p));
        for (const s of stems) if (s.lines.length > 1) { expect(s.short && !!s.label).toBe(false); if (s.compact) compact++; }
      }
    }
    console.log(`compact labels: ${compact}`);
  }, 30_000);
});

'use client';

// Replacements for the six boxes under the chart (owner, 11 Dec: "they fail to be clear in what they
// represent"). Every option uses the supply map's own groups, names and numbers.

import { groupRows, GroupTable, Swatch, Chg, type Resp } from './SupplyOptions';
import x from './x.module.css';

const pctTxt = (v: number) => `${v.toFixed(v >= 10 ? 1 : 2)}%`;

// B: one box per group of the map, no meters, every number labelled
export function FactBoxes({ d }: { d: Resp }) {
  const rows = groupRows(d);
  return (
    <section className={x.s12} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
      {rows.map((r) => (
        <div key={r.key} className={x.p} style={{ padding: '10px 12px', gap: 7 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--mute)', fontWeight: 600 }}>
            <Swatch k={r.key} />{r.label}
            {r.wallets && <span style={{ marginLeft: 'auto', letterSpacing: 0, textTransform: 'none', fontWeight: 400 }}>{r.wallets} {r.wallets === '1' ? 'wallet' : 'wallets'}</span>}
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
            <b style={{ fontSize: 22, color: 'var(--bright)', fontWeight: 500 }}>{pctTxt(r.pct)}</b>
            <span style={{ fontSize: 11, color: 'var(--mute)' }}>of supply</span>
          </div>
          <div style={{ display: 'flex', gap: 14, fontSize: 10.5, color: 'var(--mute)', fontVariantNumeric: 'tabular-nums' }}>
            <span>5 min <Chg v={r.d5m} /></span><span>15 min <Chg v={r.d15m} /></span>
          </div>
          <div style={{ fontSize: 10.5, color: 'var(--dim)', lineHeight: 1.4 }}>{r.note}</div>
        </div>
      ))}
    </section>
  );
}

// C: the groups as one full-width table, with one fact per group
export function FactTable({ d }: { d: Resp }) {
  return (
    <section className={`${x.p} ${x.s12}`}>
      <div className={x.ph}><b>GROUPS</b><span>share of supply · the map&apos;s groups</span></div>
      <div style={{ padding: '8px 12px 10px' }}><GroupTable d={d} notes /></div>
    </section>
  );
}

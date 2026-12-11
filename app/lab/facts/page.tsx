'use client';

// Three replacements for the six boxes under the chart, on the demo coin, for the owner to pick.
// Not linked from the app.

import { useEffect, useState } from 'react';
import { PriceChart } from '../../components/PriceChart';
import { Treemap, type Resp } from '../../components/SupplyOptions';
import { FactBoxes, FactTable } from '../../components/FactOptions';
import x from '../../components/x.module.css';

const OPTIONS = [
  { id: 'A', name: 'Into the map', what: 'No boxes. The map’s colour key becomes a small table: each group’s wallets, share now, and change in 5 and 15 minutes. Hover the map for the facts (launch buyers’ first 10 s, the dev’s launch buy). The chart grows to stay level with the map.' },
  { id: 'B', name: 'Boxes, fixed', what: 'One box per group of the map, same names and colours. Every number says what it is (“of supply”, “5 min”, “15 min”), no bars, no stripes, one fact per box.' },
  { id: 'C', name: 'One table', what: 'The boxes become one full-width table under the chart and map: the map’s groups as rows, with one fact per group.' },
] as const;

export default function FactsLab() {
  const [d, setD] = useState<Resp | null>(null);
  useEffect(() => { fetch('/api/xray/demo').then((r) => r.json()).then(setD); }, []);
  return (
    <div className={x.page} style={{ padding: 16 }}>
      <div style={{ color: 'var(--bright)', fontSize: 14, fontWeight: 600 }}>The six boxes: three replacements</div>
      <div style={{ color: 'var(--mute)', marginTop: 4, maxWidth: 820, lineHeight: 1.5 }}>
        Demo coin. All three use the supply map&apos;s own groups, so one name always means one number. In every option the holders box goes (holders already sit in the top strip) and repeat volume moves into the top strip.
      </div>
      {!d && <div style={{ color: 'var(--mute)', marginTop: 20 }}>loading the demo coin…</div>}
      {d && OPTIONS.map((o) => (
        <div key={o.id} style={{ marginTop: 28 }}>
          <div style={{ color: 'var(--bright)', fontSize: 13, fontWeight: 600 }}>{o.id} · {o.name}</div>
          <div style={{ color: 'var(--mute)', marginTop: 3, marginBottom: 10, maxWidth: 820, lineHeight: 1.5 }}>{o.what}</div>
          <main className={x.grid} style={{ padding: 0 }}>
            <div className={x.top}>
              <div style={{ minWidth: 0 }}>
                <PriceChart minutes={d.xray.minutes} marks={d.xray.marks} buyMarks={d.xray.buyMarks ?? []} ath={d.xray.stats.ath} priceH={o.id === 'A' ? 389 : 273} />
              </div>
              <section className={x.p}><Treemap d={d} legend={o.id === 'A' ? 'table' : 'swatches'} /></section>
            </div>
            {o.id === 'B' && <FactBoxes d={d} />}
            {o.id === 'C' && <FactTable d={d} />}
          </main>
        </div>
      ))}
    </div>
  );
}

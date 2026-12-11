'use client';

// Chart options on the example coin. Design review page, not linked from the app.

import { useEffect, useState } from 'react';
import { FlowChart, FlowLegend, type FlowVariant } from '../../components/FlowChart';
import type { Resp } from '../../components/SupplyOptions';
import x from '../../components/x.module.css';

const OPTIONS: { name: string; what: string; variant: FlowVariant; candles?: boolean }[] = [
  { name: 'A · one lane per group', what: 'Price line, then one slim lane per group from zero: launch buyers, top 10, dev, everyone else. Each lane ends with its share now and its change over the chart.', variant: 'lanes' },
  { name: 'B · insiders stacked', what: 'Price line, then launch buyers + top 10 + dev stacked on one scale: the top edge is the insiders’ total share.', variant: 'insiders' },
  { name: 'C · who holds, all of it', what: 'Price line, then every group stacked to 100%, pool hatched on top. Shows the whole split; small groups get thin.', variant: 'stack' },
  { name: 'D · option A with candles', what: 'Same as A, with 1-minute candles instead of the line.', variant: 'lanes', candles: true },
];

export default function ChartLab() {
  const [d, setD] = useState<Resp | null>(null);
  useEffect(() => { fetch('/api/xray/demo').then((r) => r.json()).then(setD); }, []);
  return (
    <div className={x.page} style={{ padding: 16 }}>
      <div style={{ color: 'var(--bright)', fontSize: 14, fontWeight: 600 }}>Chart options · example coin</div>
      <div style={{ color: 'var(--mute)', marginTop: 4, maxWidth: 760, lineHeight: 1.5 }}>
        Our own chart, no library. Dots on the price are sales by tracked wallets, sized by how much supply they sold and coloured by who sold (same colours as the supply map). Hover, or focus and use the arrow keys, for one readout of every number at that minute.
      </div>
      {!d ? <div style={{ marginTop: 20, color: 'var(--mute)' }}>Loading…</div> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 22, marginTop: 20 }}>
          {OPTIONS.map((o) => (
            <div key={o.name} style={{ width: 920, maxWidth: '100%' }}>
              <div style={{ color: 'var(--bright)', fontSize: 13, fontWeight: 600 }}>{o.name}</div>
              <div style={{ color: 'var(--mute)', fontSize: 11, lineHeight: 1.45, marginTop: 2, marginBottom: 6 }}>{o.what}</div>
              <section className={x.p}>
                <div className={x.ph}>
                  <b>MCAP</b><span>1m · last 3h</span>
                  <FlowLegend variant={o.variant} />
                </div>
                <FlowChart minutes={d.xray.minutes} marks={d.xray.marks} ath={d.xray.stats.ath} variant={o.variant} candles={o.candles} />
              </section>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

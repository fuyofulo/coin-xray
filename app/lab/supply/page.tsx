'use client';

// Supply map options, side by side on the example coin. Design review page, not linked from the app.

import { useEffect, useState } from 'react';
import { Bubbles, Skyline, ThenNow, Treemap, type Resp } from '../../components/SupplyOptions';
import { SupplyMap } from '../../components/Terminal';
import x from '../../components/x.module.css';

const OPTIONS = [
  { id: 'A', name: 'Then and now', what: 'Whole supply as one bar, 15 minutes ago above and now below. Ribbons show which groups shrank or grew. Each group gets its facts in one line, so the dev, bundle and biggest-wallet tiles can go.', C: ThenNow },
  { id: 'B', name: 'Wallet treemap', what: 'Every tracked wallet is a box, area = its share, grouped by colour. The big dotted block is everyone else. Red number = sold in the last 15 minutes.', C: Treemap },
  { id: 'C', name: 'Bubbles', what: 'Every tracked wallet is a circle, area = its share. Launch wallets are tied together. A dashed red ring is the size a wallet had 15 minutes ago, so a seller looks deflated.', C: Bubbles },
  { id: 'D', name: 'Skyline', what: 'The 20 biggest wallets as columns, biggest first, with a running total line (how much the top 10 hold together). Dashed red outline = what a wallet held 15 minutes ago.', C: Skyline },
];

export default function SupplyLab() {
  const [d, setD] = useState<Resp | null>(null);
  useEffect(() => { fetch('/api/xray/demo').then((r) => r.json()).then(setD); }, []);
  return (
    <div className={x.page} style={{ padding: 16 }}>
      <div style={{ color: 'var(--bright)', fontSize: 14, fontWeight: 600 }}>Supply map options · example coin</div>
      <div style={{ color: 'var(--mute)', marginTop: 4, maxWidth: 760 }}>
        Each panel is drawn at about a third of the screen width, the room it would get next to a bigger chart. All use the same example data.
      </div>
      {!d ? <div style={{ marginTop: 20, color: 'var(--mute)' }}>Loading…</div> : (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginTop: 16, alignItems: 'flex-start' }}>
          {OPTIONS.map(({ id, name, what, C }) => (
            <div key={id} style={{ width: 520, maxWidth: '100%' }}>
              <div style={{ color: 'var(--bright)', fontWeight: 600, marginBottom: 2 }}>{id} · {name}</div>
              <div style={{ color: 'var(--mute)', fontSize: 11, lineHeight: 1.45, minHeight: 48, marginBottom: 6 }}>{what}</div>
              <section className={x.p}><C d={d} /></section>
            </div>
          ))}
          <div style={{ width: 520, maxWidth: '100%' }}>
            <div style={{ color: 'var(--bright)', fontWeight: 600, marginBottom: 2 }}>Now · boxes</div>
            <div style={{ color: 'var(--mute)', fontSize: 11, lineHeight: 1.45, minHeight: 48, marginBottom: 6 }}>Today&apos;s map at the same width, for comparison.</div>
            <section className={x.p}>
              <div className={x.ph}><b>SUPPLY MAP</b><span>1 cell = 1% of supply</span></div>
              <SupplyMap d={{ ...d, usage: { calls: 0, cap: 0 } }} />
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

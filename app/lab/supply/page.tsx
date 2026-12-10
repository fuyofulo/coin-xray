'use client';

// Supply map options, side by side on the example coin. Design review page, not linked from the app.

import { useEffect, useState } from 'react';
import { Bubbles, Skyline, ThenNow, Treemap, type Resp } from '../../components/SupplyOptions';
import { CellsDots, CellsRounded, CellsRows, TreeGrouped, TreePastel, TreeTint } from '../../components/SupplySoft';
import { SupplyMap } from '../../components/Terminal';
import x from '../../components/x.module.css';

type Opt = { id: string; name: string; what: string; C: (p: { d: Resp }) => React.ReactNode };

const SOFT: Opt[] = [
  { id: 'T1', name: 'Treemap · tinted', what: 'See-through tiles with a thin outline in the group colour. Calmest of the three; numbers in light text.', C: TreeTint },
  { id: 'T2', name: 'Treemap · pastel', what: 'Solid soft colours, round corners, air between tiles. The 15-minute change sits in a small pill.', C: TreePastel },
  { id: 'T3', name: 'Treemap · grouped', what: 'Each group is a soft tray with its name, total and 15-minute change; its wallets sit inside it.', C: TreeGrouped },
  { id: 'C1', name: 'Cells · dots', what: 'Today’s map with round dots. A ringed dot changed hands in the last 15 minutes; the ring is the colour of the seller.', C: CellsDots },
  { id: 'C2', name: 'Cells · rounded tiles', what: 'Today’s map with round-cornered tiles. A faded tile with a small dot changed hands; the dot is the seller’s colour.', C: CellsRounded },
  { id: 'C3', name: 'Cells · a line per group', what: 'Same 1 dot = 1%, one line per group, so it reads like a list. Dashed dots are what the group let go in 15 minutes.', C: CellsRows },
];

const OLD: Opt[] = [
  { id: 'A', name: 'Then and now', what: 'Whole supply as one bar, 15 minutes ago above and now below.', C: ThenNow },
  { id: 'B', name: 'Wallet treemap', what: 'Every tracked wallet is a box, area = its share.', C: Treemap },
  { id: 'C', name: 'Bubbles', what: 'Every tracked wallet is a circle, area = its share.', C: Bubbles },
  { id: 'D', name: 'Skyline', what: 'The 20 biggest wallets as columns, with a running total.', C: Skyline },
];

const softPanel: React.CSSProperties = { background: 'var(--panel)', border: '1px solid var(--line2)', borderRadius: 12, overflow: 'hidden' };

function Card({ o, d, soft }: { o: Opt; d: Resp; soft?: boolean }) {
  return (
    <div style={{ width: 520, maxWidth: '100%' }}>
      <div style={{ color: 'var(--bright)', fontWeight: 600, marginBottom: 2 }}>{o.id} · {o.name}</div>
      <div style={{ color: 'var(--mute)', fontSize: 11, lineHeight: 1.45, minHeight: 34, marginBottom: 6 }}>{o.what}</div>
      <section className={soft ? undefined : x.p} style={soft ? softPanel : undefined}><o.C d={d} /></section>
    </div>
  );
}

export default function SupplyLab() {
  const [d, setD] = useState<Resp | null>(null);
  useEffect(() => { fetch('/api/xray/demo').then((r) => r.json()).then(setD); }, []);
  const row = { display: 'flex', flexWrap: 'wrap' as const, gap: 16, marginTop: 12, alignItems: 'flex-start' };
  return (
    <div className={x.page} style={{ padding: 16 }}>
      <div style={{ color: 'var(--bright)', fontSize: 14, fontWeight: 600 }}>Supply map options · example coin</div>
      <div style={{ color: 'var(--mute)', marginTop: 4, maxWidth: 760 }}>
        Round 2: softer takes on the wallet treemap and today&apos;s cells. Each panel is drawn at about a third of the screen width. All use the same example data.
      </div>
      {!d ? <div style={{ marginTop: 20, color: 'var(--mute)' }}>Loading…</div> : (
        <>
          <div style={row}>{SOFT.map((o) => <Card key={o.id} o={o} d={d} soft />)}</div>
          <div style={{ color: 'var(--bright)', fontSize: 13, fontWeight: 600, marginTop: 36 }}>Round 1, for comparison</div>
          <div style={row}>
            {OLD.map((o) => <Card key={o.id} o={o} d={d} />)}
            <div style={{ width: 520, maxWidth: '100%' }}>
              <div style={{ color: 'var(--bright)', fontWeight: 600, marginBottom: 2 }}>Now · boxes</div>
              <div style={{ color: 'var(--mute)', fontSize: 11, lineHeight: 1.45, minHeight: 34, marginBottom: 6 }}>Today&apos;s map at the same width.</div>
              <section className={x.p}>
                <div className={x.ph}><b>SUPPLY MAP</b><span>1 cell = 1% of supply</span></div>
                <SupplyMap d={{ ...d, usage: { calls: 0, cap: 0 } }} />
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

'use client';

// Supply map options, side by side on the example coin. Design review page, not linked from the app.

import { useEffect, useState } from 'react';
import { Treemap, type Resp, type Sep } from '../../components/SupplyOptions';
import { SupplyMap } from '../../components/Terminal';
import x from '../../components/x.module.css';

const SEPS: { sep: Sep; name: string; what: string }[] = [
  { sep: 'gap', name: 'as is', what: 'Round 1: a dark gap around every tile.' },
  { sep: 'tone', name: 'tone on tone', what: 'Tiles touch. The line between them is a darker shade of their own colour, not black.' },
  { sep: 'cushion', name: 'cushion', what: 'Tiles touch, no line at all. Each tile darkens gently towards its edges, so the edge is felt, not drawn.' },
  { sep: 'grouped', name: 'grouped', what: 'A small gap only between groups. Inside a group, tone-on-tone lines, so each group reads as one block.' },
];

function Card({ title, what, children }: { title: string; what: string; children: React.ReactNode }) {
  return (
    <div style={{ width: 520, maxWidth: '100%' }}>
      <div style={{ color: 'var(--bright)', fontWeight: 600, marginBottom: 2 }}>{title}</div>
      <div style={{ color: 'var(--mute)', fontSize: 11, lineHeight: 1.45, minHeight: 34, marginBottom: 6 }}>{what}</div>
      <section className={x.p}>{children}</section>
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
        Round 3: same colours, softer separation. Each row is one design with four ways of separating the shapes. Panels are drawn at about a third of the screen width.
      </div>
      {!d ? <div style={{ marginTop: 20, color: 'var(--mute)' }}>Loading…</div> : (
        <>
          <div style={{ color: 'var(--bright)', fontSize: 13, fontWeight: 600, marginTop: 24 }}>Wallet treemap</div>
          <div style={row}>
            {SEPS.map((s) => <Card key={s.sep} title={`Treemap · ${s.name}`} what={s.what}><Treemap d={d} sep={s.sep} /></Card>)}
          </div>
          <div style={{ color: 'var(--bright)', fontSize: 13, fontWeight: 600, marginTop: 32 }}>Boxes (1 cell = 1%)</div>
          <div style={row}>
            {SEPS.map((s) => (
              <Card key={s.sep} title={`Boxes · ${s.name}`} what={s.what}>
                <div className={x.ph}><b>SUPPLY MAP</b><span>1 cell = 1% of supply</span></div>
                <SupplyMap d={{ ...d, usage: { calls: 0, cap: 0 } }} sep={s.sep} />
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

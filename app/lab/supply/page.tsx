'use client';

// Supply map options on the example coin. Design review page, not linked from the app.

import { useEffect, useState } from 'react';
import { PALETTES, Treemap, type Resp } from '../../components/SupplyOptions';
import x from '../../components/x.module.css';

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ width: 520, maxWidth: '100%' }}>
      <div style={{ color: 'var(--mute)', fontSize: 11, marginBottom: 6 }}>{title}</div>
      <section className={x.p}>{children}</section>
    </div>
  );
}

export default function SupplyLab() {
  const [d, setD] = useState<Resp | null>(null);
  useEffect(() => { fetch('/api/xray/demo').then((r) => r.json()).then(setD); }, []);
  return (
    <div className={x.page} style={{ padding: 16 }}>
      <div style={{ color: 'var(--bright)', fontSize: 14, fontWeight: 600 }}>Supply map options · example coin</div>
      <div style={{ color: 'var(--mute)', marginTop: 4, maxWidth: 760 }}>
        Round 4: wallet treemap only, no dotted fill. One row per palette. Left: thin lines between tiles. Right: no lines; wallets in the same group are told apart by lighter tints of the group colour, never darker.
      </div>
      {!d ? <div style={{ marginTop: 20, color: 'var(--mute)' }}>Loading…</div> : PALETTES.map((p) => (
        <div key={p.name} style={{ marginTop: 24 }}>
          <div style={{ color: 'var(--bright)', fontSize: 13, fontWeight: 600 }}>{p.name}</div>
          <div style={{ color: 'var(--mute)', fontSize: 11, lineHeight: 1.45, maxWidth: 760, marginTop: 2 }}>{p.what}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginTop: 8, alignItems: 'flex-start' }}>
            <Card title="thin lines"><Treemap d={d} palette={p} lines /></Card>
            <Card title="no lines"><Treemap d={d} palette={p} lines={false} /></Card>
          </div>
        </div>
      ))}
    </div>
  );
}

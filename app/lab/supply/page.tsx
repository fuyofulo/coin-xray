'use client';

// Supply map options on the example coin. Design review page, not linked from the app.

import { useEffect, useState } from 'react';
import { POOL_OPTIONS, Treemap, type Resp } from '../../components/SupplyOptions';
import x from '../../components/x.module.css';

export default function SupplyLab() {
  const [d, setD] = useState<Resp | null>(null);
  useEffect(() => { fetch('/api/xray/demo').then((r) => r.json()).then(setD); }, []);
  return (
    <div className={x.page} style={{ padding: 16 }}>
      <div style={{ color: 'var(--bright)', fontSize: 14, fontWeight: 600 }}>Supply map options · example coin</div>
      <div style={{ color: 'var(--mute)', marginTop: 4, maxWidth: 760 }}>
        Round 6: locked look (mix A, lime dev, no lines). The pool read as empty space; here are two colours and two patterns for it. Hover any tile for its details.
      </div>
      {!d ? <div style={{ marginTop: 20, color: 'var(--mute)' }}>Loading…</div> : (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginTop: 20, alignItems: 'flex-start' }}>
          {POOL_OPTIONS.map((p) => (
            <div key={p.name} style={{ width: 520, maxWidth: '100%' }}>
              <div style={{ color: 'var(--bright)', fontSize: 13, fontWeight: 600 }}>{p.name}</div>
              <div style={{ color: 'var(--mute)', fontSize: 11, lineHeight: 1.45, marginTop: 2, marginBottom: 6, minHeight: 32 }}>{p.what}</div>
              <section className={x.p}><Treemap d={d} palette={p} lines={false} /></section>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

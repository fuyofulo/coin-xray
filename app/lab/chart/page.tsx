'use client';

// The price chart on its own, for design review: the made-up packed coin at full and phone width,
// then the demo coin. Zoom is the range buttons (owner's pick, 11 Dec). Not linked from the app.

import { useEffect, useState } from 'react';
import { PriceChart, SKINS, type SkinKey } from '../../components/PriceChart';
import { crowdedExample } from '@/lib/crowdedExample';
import type { Resp } from '../../components/SupplyOptions';
import x from '../../components/x.module.css';

const SKIN_KEYS = Object.keys(SKINS) as SkinKey[];
const CROWD = crowdedExample();

export default function ChartLab() {
  const [d, setD] = useState<Resp | null>(null);
  const [skin, setSkin] = useState<SkinKey>('graphite');
  useEffect(() => { fetch('/api/xray/demo').then((r) => r.json()).then(setD); }, []);
  return (
    <div className={x.page} style={{ padding: 16 }}>
      <div style={{ color: 'var(--bright)', fontSize: 14, fontWeight: 600 }}>Price chart</div>
      <div style={{ color: 'var(--mute)', marginTop: 4, maxWidth: 780, lineHeight: 1.5 }}>
        Range buttons zoom in time; zoomed in, drag to move; double-click or Esc shows everything. The price scale fits the minutes in view.
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 14 }}>
        <span style={{ color: 'var(--mute)', fontSize: 11 }}>background</span>
        {SKIN_KEYS.map((k) => (
          <button key={k} onClick={() => setSkin(k)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '5px 10px', fontSize: 11, cursor: 'pointer', fontFamily: 'inherit', color: skin === k ? 'var(--bright)' : 'var(--mute)', background: skin === k ? 'var(--line)' : 'transparent', border: `1px solid ${skin === k ? 'var(--input)' : 'var(--line)'}`, borderRadius: 4 }}>
            <span style={{ width: 14, height: 14, borderRadius: 3, background: SKINS[k].bg, border: '1px solid #3a4250' }} />{SKINS[k].name}
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start', marginTop: 20 }}>
        <div style={{ width: 940, maxWidth: '100%' }}>
          <div style={{ color: 'var(--mute)', fontSize: 11, marginBottom: 5 }}>Packed coin · EXAMPLE, made-up moves</div>
          <PriceChart minutes={CROWD.minutes} marks={CROWD.marks} buyMarks={CROWD.buyMarks} ath={CROWD.ath} skin={skin} />
        </div>
        <div style={{ width: 400, maxWidth: '100%' }}>
          <div style={{ color: 'var(--mute)', fontSize: 11, marginBottom: 5 }}>Phone width</div>
          <PriceChart minutes={CROWD.minutes} marks={CROWD.marks} buyMarks={CROWD.buyMarks} ath={CROWD.ath} skin={skin} />
        </div>
      </div>
      {d && (
        <div style={{ marginTop: 28, width: 940, maxWidth: '100%' }}>
          <div style={{ color: 'var(--mute)', fontSize: 11, marginBottom: 6 }}>Demo coin from the indexer</div>
          <PriceChart minutes={d.xray.minutes} marks={d.xray.marks} buyMarks={d.xray.buyMarks ?? []} ath={d.xray.stats.ath} skin={skin} />
        </div>
      )}
    </div>
  );
}

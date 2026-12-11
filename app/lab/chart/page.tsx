'use client';

// The price chart on its own, for design review: four ways to zoom, each on the made-up packed coin
// at full and phone width, then the demo coin. Not linked from the app.

import { useEffect, useState } from 'react';
import { PriceChart, SKINS, type SkinKey, type ZoomStyle } from '../../components/PriceChart';
import { crowdedExample } from '@/lib/crowdedExample';
import type { Resp } from '../../components/SupplyOptions';
import x from '../../components/x.module.css';

const SKIN_KEYS = Object.keys(SKINS) as SkinKey[];
const CROWD = crowdedExample();

const OPTIONS: { key: ZoomStyle; name: string; how: string }[] = [
  { key: 'buttons', name: 'A · Range buttons', how: 'Buttons 15m / 30m / 1h / all in the header. When zoomed in, drag the chart left or right to move through time. Double-click or Esc shows everything again.' },
  { key: 'brush', name: 'B · Drag to zoom', how: 'Drag across any stretch of the chart to zoom into it. A "reset zoom" button comes back. No buttons, no panning.' },
  { key: 'navigator', name: 'C · Overview strip', how: 'A small strip of the whole history under the chart, with a window on it. Drag the window to move, drag its edges to widen or narrow, click elsewhere to jump. Range buttons too.' },
  { key: 'wheel', name: 'D · Trading terminal', how: 'Scroll the mouse wheel over the chart to zoom around the pointer; drag to move; pinch on a phone. Range buttons too. Closest to TradingView.' },
];

export default function ChartLab() {
  const [d, setD] = useState<Resp | null>(null);
  const [skin, setSkin] = useState<SkinKey>('graphite');
  const [demoZoom, setDemoZoom] = useState<ZoomStyle>('buttons');
  useEffect(() => { fetch('/api/xray/demo').then((r) => r.json()).then(setD); }, []);
  return (
    <div className={x.page} style={{ padding: 16 }}>
      <div style={{ color: 'var(--bright)', fontSize: 14, fontWeight: 600 }}>Price chart · four ways to zoom</div>
      <div style={{ color: 'var(--mute)', marginTop: 4, maxWidth: 780, lineHeight: 1.5 }}>
        Zoom changes time only; the price scale always fits the minutes in view. Hover still names who moved. Pick one and the others get removed.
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
      {OPTIONS.map((o) => (
        <div key={o.key} style={{ marginTop: 28 }}>
          <div style={{ color: 'var(--bright)', fontSize: 13, fontWeight: 600 }}>{o.name}</div>
          <div style={{ color: 'var(--mute)', marginTop: 3, maxWidth: 780, lineHeight: 1.5, fontSize: 12 }}>{o.how}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start', marginTop: 10 }}>
            <div style={{ width: 940, maxWidth: '100%' }}>
              <div style={{ color: 'var(--mute)', fontSize: 11, marginBottom: 5 }}>Packed coin · EXAMPLE, made-up moves</div>
              <PriceChart minutes={CROWD.minutes} marks={CROWD.marks} buyMarks={CROWD.buyMarks} ath={CROWD.ath} skin={skin} zoom={o.key} />
            </div>
            <div style={{ width: 400, maxWidth: '100%' }}>
              <div style={{ color: 'var(--mute)', fontSize: 11, marginBottom: 5 }}>Phone width</div>
              <PriceChart minutes={CROWD.minutes} marks={CROWD.marks} buyMarks={CROWD.buyMarks} ath={CROWD.ath} skin={skin} zoom={o.key} />
            </div>
          </div>
        </div>
      ))}
      {d && (
        <div style={{ marginTop: 28, width: 940, maxWidth: '100%' }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
            <span style={{ color: 'var(--mute)', fontSize: 11 }}>Demo coin from the indexer, zoom</span>
            {OPTIONS.map((o) => (
              <button key={o.key} onClick={() => setDemoZoom(o.key)}
                style={{ padding: '3px 8px', fontSize: 11, cursor: 'pointer', fontFamily: 'inherit', color: demoZoom === o.key ? 'var(--bright)' : 'var(--mute)', background: demoZoom === o.key ? 'var(--line)' : 'transparent', border: '1px solid var(--line)', borderRadius: 4 }}>{o.name.slice(0, 1)}</button>
            ))}
          </div>
          <PriceChart key={demoZoom} minutes={d.xray.minutes} marks={d.xray.marks} buyMarks={d.xray.buyMarks ?? []} ath={d.xray.stats.ath} skin={skin} zoom={demoZoom} />
        </div>
      )}
    </div>
  );
}

'use client';

// The stems price chart on the example coin and on a made-up crowded coin. Design review page, not linked from the app.
// The supply section under the chart is designed separately, later.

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
      <div style={{ color: 'var(--bright)', fontSize: 14, fontWeight: 600 }}>Price chart · stems</div>
      <div style={{ color: 'var(--mute)', marginTop: 4, maxWidth: 780, lineHeight: 1.5 }}>
        A stem hangs from the price where a big wallet moved: down means they sold, up means they bought. A big move is one wallet buying or selling at least 0.5% of supply within a minute. Colour says who. Labels never overlap; moves by one group close together share one stem, so each group is named once per stretch. Hover, or click the chart and use the arrow keys, to see each wallet.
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
      {!d ? <div style={{ marginTop: 20, color: 'var(--mute)' }}>Loading…</div> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 26, marginTop: 18 }}>
          {[
            { name: 'Example coin', what: 'The demo coin from the indexer.', w: 940, data: { minutes: d.xray.minutes, marks: d.xray.marks, buyMarks: d.xray.buyMarks ?? [], ath: d.xray.stats.ath } },
            { name: 'Crowded · EXAMPLE, made-up moves', what: '28 big moves packed into bunches: sales and buys in the same minutes, every group, the same group selling again ten minutes later.', w: 940, data: CROWD },
            { name: 'Crowded at phone width · EXAMPLE', what: 'The same made-up coin at 400 px.', w: 400, data: CROWD },
          ].map((o) => (
            <div key={o.name} style={{ width: o.w, maxWidth: '100%' }}>
              <div style={{ color: 'var(--bright)', fontSize: 13, fontWeight: 600 }}>{o.name}</div>
              <div style={{ color: 'var(--mute)', fontSize: 11, lineHeight: 1.45, marginTop: 2, marginBottom: 7, maxWidth: 780 }}>{o.what}</div>
              <PriceChart minutes={o.data.minutes} marks={o.data.marks} buyMarks={o.data.buyMarks} ath={o.data.ath} look="stems" skin={skin} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

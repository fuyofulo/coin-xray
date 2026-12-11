'use client';

// Price chart options on the example coin. Design review page, not linked from the app.
// The supply section under the chart is designed separately, later.

import { useEffect, useState } from 'react';
import { PriceChart, SKINS, type PriceLook, type SkinKey } from '../../components/PriceChart';
import type { Resp } from '../../components/SupplyOptions';
import x from '../../components/x.module.css';

const LOOKS: { name: string; what: string; look: PriceLook }[] = [
  { name: 'A · stems', what: 'A stem hangs from the price where a big wallet moved: down means they sold, up means they bought. Its length grows with the share of supply, and the end says who and how much.', look: 'stems' },
  { name: 'B · big-wallet tape', what: 'A strip under the price replaces volume. Big buys rise above the middle line, big sales drop below it, coloured by who, sized by share of supply.', look: 'tape' },
  { name: 'C · flags', what: 'Each move gets a chip above the chart in words: filled when they sold, outlined when they bought, with a hairline down to the moment on the price.', look: 'flags' },
  { name: 'D · the line tells', what: 'No markers. The price line itself turns red over the minutes a big wallet sold and blue where one bought, with a short caption naming who.', look: 'line' },
];
const SKIN_KEYS = Object.keys(SKINS) as SkinKey[];

export default function ChartLab() {
  const [d, setD] = useState<Resp | null>(null);
  const [skin, setSkin] = useState<SkinKey>('graphite');
  useEffect(() => { fetch('/api/xray/demo').then((r) => r.json()).then(setD); }, []);
  return (
    <div className={x.page} style={{ padding: 16 }}>
      <div style={{ color: 'var(--bright)', fontSize: 14, fontWeight: 600 }}>Price chart options · example coin</div>
      <div style={{ color: 'var(--mute)', marginTop: 4, maxWidth: 780, lineHeight: 1.5 }}>
        Four ways to show where a big wallet bought or sold. A big move is one wallet buying or selling at least 0.5% of supply within a minute; moves by the same group a minute or two apart count as one. Colour says who (supply map colours). Hover, or click the chart and use the arrow keys, to see each wallet.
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
          {LOOKS.map((o) => (
            <div key={o.name} style={{ width: 940, maxWidth: '100%' }}>
              <div style={{ color: 'var(--bright)', fontSize: 13, fontWeight: 600 }}>{o.name}</div>
              <div style={{ color: 'var(--mute)', fontSize: 11, lineHeight: 1.45, marginTop: 2, marginBottom: 7, maxWidth: 780 }}>{o.what}</div>
              <PriceChart minutes={d.xray.minutes} marks={d.xray.marks} buyMarks={d.xray.buyMarks ?? []} ath={d.xray.stats.ath} look={o.look} skin={skin} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

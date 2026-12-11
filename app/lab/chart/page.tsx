'use client';

// Ways to show who moved on the price chart, for the owner to pick. Design review page, not linked from the app.
// The supply section under the chart is designed separately, later.

import { useEffect, useState } from 'react';
import { PriceChart, SKINS, type PriceLook, type SkinKey } from '../../components/PriceChart';
import { crowdedExample } from '@/lib/crowdedExample';
import type { Resp } from '../../components/SupplyOptions';
import x from '../../components/x.module.css';

const SKIN_KEYS = Object.keys(SKINS) as SkinKey[];
const CROWD = crowdedExample();

const OPTIONS: { look: PriceLook; name: string; what: string }[] = [
  { look: 'badges', name: 'A \u00b7 Who badges', what: 'The line stays thin; over a minute a group moved it takes that group\u2019s colour. Every burst gets a tag right under the line for a sale, over it for a buy: one round badge per group (L launch buyers, T top 10, D dev, W big wallet) and the burst total in words, sold or bought. Hover a minute for each wallet.' },
  { look: 'pills', name: 'B \u00b7 Who pills', what: 'Same thin line. Every burst gets one pill per group in plain words, such as \u201cdev sold 3.1%\u201d: filled for a sale and hung under the line, outlined for a buy and standing over it. Hover a minute for each wallet.' },
];

export default function ChartLab() {
  const [d, setD] = useState<Resp | null>(null);
  const [skin, setSkin] = useState<SkinKey>('graphite');
  useEffect(() => { fetch('/api/xray/demo').then((r) => r.json()).then(setD); }, []);
  return (
    <div className={x.page} style={{ padding: 16 }}>
      <div style={{ color: 'var(--bright)', fontSize: 14, fontWeight: 600 }}>Price chart · who moved, named</div>
      <div style={{ color: 'var(--mute)', marginTop: 4, maxWidth: 780, lineHeight: 1.5 }}>
        A big move is one wallet buying or selling at least 0.5% of supply within a minute. Real dumps come in bursts: several groups inside the same minute or two. Each option below shows the made-up packed coin at full and at phone width, then the demo coin. Hover, or click a chart and use the arrow keys, to see each wallet in a minute.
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
      <div style={{ display: 'flex', flexDirection: 'column', gap: 40, marginTop: 20 }}>
        {OPTIONS.map((o) => (
          <section key={o.look} id={o.look}>
            <div style={{ color: 'var(--bright)', fontSize: 14, fontWeight: 600 }}>{o.name}</div>
            <div style={{ color: 'var(--mute)', fontSize: 11, lineHeight: 1.5, marginTop: 3, marginBottom: 10, maxWidth: 780 }}>{o.what}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start' }}>
              <div style={{ width: 940, maxWidth: '100%' }}>
                <div style={{ color: 'var(--mute)', fontSize: 11, marginBottom: 5 }}>Packed coin · EXAMPLE, made-up moves</div>
                <PriceChart minutes={CROWD.minutes} marks={CROWD.marks} buyMarks={CROWD.buyMarks} ath={CROWD.ath} look={o.look} skin={skin} />
              </div>
              <div style={{ width: 400, maxWidth: '100%' }}>
                <div style={{ color: 'var(--mute)', fontSize: 11, marginBottom: 5 }}>Same coin at phone width</div>
                <PriceChart minutes={CROWD.minutes} marks={CROWD.marks} buyMarks={CROWD.buyMarks} ath={CROWD.ath} look={o.look} skin={skin} />
              </div>
              {d && (
                <div style={{ width: 940, maxWidth: '100%' }}>
                  <div style={{ color: 'var(--mute)', fontSize: 11, marginBottom: 5 }}>Demo coin from the indexer</div>
                  <PriceChart minutes={d.xray.minutes} marks={d.xray.marks} buyMarks={d.xray.buyMarks ?? []} ath={d.xray.stats.ath} look={o.look} skin={skin} />
                </div>
              )}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

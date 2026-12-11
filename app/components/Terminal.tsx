'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { CoinMeta } from '@/lib/source';
import type { ChainSignals, FeedRow, HolderRow, Xray } from '@/lib/types';
import { PasteBox } from './PasteBox';
import { PriceChart } from './PriceChart';
import { Treemap } from './SupplyOptions';
import x from './x.module.css';

type Resp = { meta: CoinMeta; xray: Xray; usage: { calls: number; cap: number } };

const POLL_MS = 5000; // the server shares its own refresh times, so this costs no extra CoinGecko calls

const TAG_STYLE: Record<string, [string, string]> = {
  DEV: ['#232b12', '#a3e635'],
  LB: ['#2e2310', '#f2b33d'],
  BUNDLE: ['#2e2310', '#f2b33d'],
  TOP: ['#33161f', '#ff5d8f'],
  NEW: ['#0d2622', '#2fc4a8'],
  RPT: ['#24221e', '#a39b90'],
};

// ---- formatting --------------------------------------------------------------
const usd = (v: number | null | undefined) => {
  if (v == null || !Number.isFinite(v)) return '–';
  const a = Math.abs(v);
  if (a >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `$${(v / 1e3).toFixed(1)}k`;
  if (a >= 1e3) return `$${Math.round(v).toLocaleString('en-US')}`;
  return `$${v.toFixed(0)}`;
};
const pct = (v: number | null | undefined, d = 1) => (v == null ? '–' : `${v.toFixed(d)}%`);
const sgn = (v: number, d = 1) => (Math.abs(v) < 0.05 ? '0.0' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(d)}`);
const dcol = (v: number | null | undefined) => (v == null || Math.abs(v) < 0.05 ? 'var(--dim)' : v > 0 ? 'var(--buy)' : 'var(--sell)');
const short = (a: string) => (a.length > 10 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a);
const hhmmss = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const ago = (ms: number | null) => (ms == null ? '–' : ms < 60e3 ? `${Math.round(ms / 1000)}s` : ms < 3600e3 ? `${Math.round(ms / 60e3)}m` : `${(ms / 3600e3).toFixed(1)}h`);
const span = (from: string | null) => {
  if (!from) return null;
  const ms = Date.now() - Date.parse(from);
  return ms < 3600e3 ? `${Math.round(ms / 60e3)}m` : ms < 86400e3 ? `${(ms / 3600e3).toFixed(1)}h` : `${(ms / 86400e3).toFixed(1)}d`;
};
const tagStyle = (tag: string) => {
  const [bg, fg] = TAG_STYLE[tag.replace(/[^A-Z]/g, '')] ?? TAG_STYLE.RPT;
  return { background: bg, color: fg };
};

export function Terminal({ coin }: { coin: string }) {
  const [data, setData] = useState<Resp | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [min, setMin] = useState(0);
  const [lastOk, setLastOk] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const r = await fetch(`/api/xray/${coin}?min=${min}`, { cache: 'no-store' });
        const j = await r.json();
        if (stop) return;
        if (!r.ok) setErr(j.error ?? `HTTP ${r.status}`);
        else { setData(j); setErr(null); setLastOk(Date.now()); }
      } catch (e) {
        if (!stop) setErr(String(e));
      }
      if (!stop) timer = setTimeout(load, document.hidden ? POLL_MS * 6 : POLL_MS);
    };
    load();
    return () => { stop = true; clearTimeout(timer); };
  }, [coin, min]);

  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, []);

  const sym = data?.meta.symbol;
  useEffect(() => {
    if (sym) document.title = `$${sym} · Coin X-ray`;
  }, [sym]);

  const fresh = lastOk > 0 && now - lastOk < POLL_MS * 4;

  return (
    <div className={x.page}>
      <header className={x.bar}>
        <Link href="/" className={x.logo}>X-RAY<i>_</i></Link>
        <PasteBox initial={coin} />
        <div className={x.badges}>
          {data && (data.meta.example
            ? <span className={`${x.tag} ${x.example}`}>EXAMPLE DATA</span>
            : <span className={`${x.tag} ${x.plan}`}>{data.meta.plan === 'demo' ? 'FREE KEY' : 'ANALYST KEY'}</span>)}
          <span className={`${x.tag} ${fresh ? x.live : x.stale}`}>{fresh ? '● LIVE' : '○ CONNECTING'}</span>
        </div>
      </header>
      {err && !data && <div className={x.err}>Couldn&apos;t load this coin: {err}</div>}
      {data && <Body d={data} min={min} setMin={setMin} />}
    </div>
  );
}

function Body({ d, min, setMin }: { d: Resp; min: number; setMin: (n: number) => void }) {
  const [at, setAt] = useState<number | null>(null); // chart minute under the pointer: the supply map shows that minute
  const { meta, xray } = d;
  const s = xray.stats;
  const holdersLocked = meta.gated.includes('holders');
  const fromAth = s.mcap != null && s.ath ? (s.mcap / s.ath - 1) * 100 : null;
  const stats: { k: string; v: string; d?: string; dc?: string }[] = [
    { k: 'mcap', v: usd(s.mcap), d: s.mcapChange5mPct == null ? '' : `${sgn(s.mcapChange5mPct)}% 5m`, dc: dcol(s.mcapChange5mPct) },
    { k: 'ath', v: usd(s.ath), d: fromAth == null ? '' : `${sgn(fromAth, 0)}%`, dc: dcol(fromAth) },
    { k: 'liq', v: usd(meta.liquidityUsd) },
    { k: 'vol 1h', v: usd(s.vol1h) },
    { k: 'b/s 5m', v: `${s.buys5m}/${s.sells5m}` },
    { k: 'holders', v: s.holders == null ? '–' : s.holders.toLocaleString('en-US'), d: s.holdersDelta15m == null ? '' : `${sgn(s.holdersDelta15m, 0)} 15m`, dc: dcol(s.holdersDelta15m) },
    { k: 'last trade', v: ago(s.lastTradeAgoMs) },
  ];
  const where = [short(meta.address), meta.graduatedAt ? `pump.fun → ${meta.dex ?? 'pool'}` : meta.dex, meta.graduatedAt ? `graduated ${span(meta.graduatedAt)} ago` : null, meta.poolCreatedAt && !meta.graduatedAt ? `pool age ${span(meta.poolCreatedAt)}` : null]
    .filter(Boolean)
    .join(' · ');

  return (
    <>
      <section className={x.strip}>
        <div className={x.cell}>
          <div className={x.name}>
            {meta.image && <img src={meta.image} alt="" width={22} height={22} />}${meta.symbol} <small>{meta.name}</small>
          </div>
          <div className={x.sub}>
            {meta.example ? where : <a href={`https://www.geckoterminal.com/solana/pools/${meta.pool}`} target="_blank" rel="noreferrer">{where}</a>}
          </div>
        </div>
        {stats.map((st) => (
          <div key={st.k} className={x.cell}>
            <span className={x.k}>{st.k}</span>
            <span className={x.v}>{st.v} {st.d && <span style={{ color: st.dc }}>{st.d}</span>}</span>
          </div>
        ))}
      </section>

      <main className={x.grid}>
        {/* the chart gets 65% of the row, the supply map the rest */}
        <div className={x.top}>
        <div style={{ minWidth: 0 }}>
          {xray.minutes.length > 0
            ? <PriceChart minutes={xray.minutes} marks={xray.marks} buyMarks={xray.buyMarks ?? []} ath={s.ath} priceH={265} onHover={setAt} />
            : <section className={x.p}><div className={x.empty}>No trades yet.</div></section>}
        </div>

        <section className={x.p}>
          <Treemap d={d} at={at} />
          {holdersLocked && !xray.chain && (
            <div className={x.lock}>
              <b>Top holders and launch buyers need CoinGecko&apos;s Analyst key.</b> This free key sees the pool{meta.poolTokensEstimated ? ' (estimated from its liquidity)' : ''} and the dev; everything else counts as &ldquo;everyone else&rdquo;.
            </div>
          )}
        </section>
        </div>

        <Tiles d={d} />

        <section className={`${x.p} ${x.s7}`}>
          <div className={x.ph}>
            <b>TRADES</b><span>tagged by who</span>
            <span className={x.right}>
              <span className={x.filters}>
                {[0, 100, 1000].map((m) => (
                  <button key={m} aria-pressed={min === m} onClick={() => setMin(m)}>{m === 0 ? 'all' : `≥ ${usd(m)}`}</button>
                ))}
              </span>
            </span>
          </div>
          <Feed rows={xray.feed} />
        </section>

        <section className={`${x.p} ${x.s5}`}>
          <div className={x.ph}>
            <b>TOP HOLDERS</b>
            <span>excl. pool {pct(xray.groups.find((g) => g.key === 'pool')?.pct)}</span>
            <span className={x.right}>{xray.chain ? 'Solana · every 10 s' : 'Δ = 15m'}</span>
          </div>
          {xray.chain ? (
            <ChainHolders c={xray.chain} />
          ) : holdersLocked ? (
            <div className={x.lock}><b>Reading holders from Solana…</b></div>
          ) : (
            <Holders rows={xray.topHolders} />
          )}
        </section>

        <section className={`${x.p} ${x.s7}`}>
          <div className={x.ph}>
            <b>HOLDER MOVES</b><span>balance changes of 0.1%+ of supply</span>
            <span className={x.right}>{xray.chain ? `watching ${ago(xray.chain.watchingMs)}` : ''}</span>
          </div>
          <Moves c={xray.chain} />
        </section>

        <section className={`${x.p} ${x.s5}`}>
          <div className={x.ph}><b>LAUNCH</b><span>first 10 s after create, from Solana</span></div>
          <LaunchBox c={xray.chain} />
        </section>

        {xray.notes.length > 0 && (
          <div className={x.notes}>{xray.notes.map((n) => <span key={n}>· {n}</span>)}</div>
        )}
        <footer className={x.foot}>
          <span>
            Data: <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko API</a> (GeckoTerminal on-chain) ·
            trades refresh {meta.plan === 'demo' ? 'every 30-60 s on the free key' : 'every 10 s'} · {d.usage.calls} calls today
          </span>
          <span>shows what wallets did · not a prediction</span>
        </footer>
      </main>
    </>
  );
}

// ---- tiles ---------------------------------------------------------------------
function Tiles({ d }: { d: Resp }) {
  const { xray, meta } = d;
  const t = xray.tiles;
  const c = xray.chain;
  const historyLocked = meta.gated.includes('history');
  const watched = c ? `after 5 min of watching (${ago(c.watchingMs)} so far)` : 'reading Solana…';
  const b = c?.bundle;
  const launchSub =
    c?.launch.state === 'reading' ? 'reading the launch from Solana…'
    : c?.launch.state === 'unavailable' ? c.launch.reason
    : b ? `got ${b.boughtPct.toFixed(1)}% in the first 10 s · ${b.soldOut}/${b.wallets} sold out` : 'reading Solana…';
  const big = c?.biggest;
  const tiles: { k: string; v: string | null; d?: string; dc?: string; fill?: number; sub: string; right?: string }[] = [
    {
      k: 'top 10 let go · 5m', v: c?.top10.out5m == null ? null : pct(c.top10.out5m, 2), fill: (c?.top10.out5m ?? 0) * 10,
      sub: c?.top10.out5m == null ? watched : `${c.top10.sellers5m} of them sold or sent`, right: c ? `hold ${pct(c.top10.pct)}` : '',
    },
    {
      k: 'biggest wallet', v: big ? pct(big.pct, 2) : null, d: big?.d5m != null ? `${sgn(big.d5m, 2)} 5m` : '', dc: dcol(big?.d5m), fill: (big?.pct ?? 0) * 5,
      sub: big ? (big.dropIfSoldPct != null ? `selling it all moves price −${big.dropIfSoldPct.toFixed(0)}%` : short(big.address)) : 'reading Solana…',
      right: big?.tag ?? (big ? short(big.address) : ''),
    },
    {
      k: 'launch bundle holds', v: b ? pct(b.holdPct) : null, d: b?.d5m != null ? `${sgn(b.d5m)} 5m` : '', dc: dcol(b?.d5m), fill: b?.holdPct ?? 0,
      sub: launchSub, right: b ? `${b.wallets} wallets` : '',
    },
    {
      k: 'dev holds', v: t.devHoldPct == null ? null : pct(t.devHoldPct, 2), d: c?.dev?.d5m != null ? `${sgn(c.dev.d5m, 2)} 5m` : '', dc: dcol(c?.dev?.d5m), fill: (t.devHoldPct ?? 0) * 5,
      sub: c?.dev?.boughtPct != null ? `bought ${c.dev.boughtPct.toFixed(2)}% at launch` : meta.dev ? short(meta.dev) : 'dev unknown',
      right: meta.dev ? short(meta.dev) : '',
    },
    { k: 'repeat volume · 1h', v: t.repeatVol1hPct == null ? null : pct(t.repeatVol1hPct, 0), fill: t.repeatVol1hPct ?? 0, sub: 'wallets with 10+ trades', right: historyLocked ? 'of volume seen' : 'of volume' },
    { k: 'holders · 15m', v: t.holdersDelta15m == null ? null : sgn(t.holdersDelta15m, 0), dc: dcol(t.holdersDelta15m), sub: t.holdersDelta15m == null ? 'after 15 min of watching' : `${xray.stats.holders?.toLocaleString('en-US')} total`, right: 'net new' },
  ];
  return (
    <section className={`${x.tiles} ${x.s12}`}>
      {tiles.map((g) => (
        <div key={g.k} className={`${x.p} ${x.tile} ${g.v == null ? x.tileOff : ''}`}>
          <span className={x.k}>{g.k}</span>
          <div className={x.tv}><b style={{ color: g.v == null ? 'var(--dim)' : g.d ? undefined : g.dc }}>{g.v ?? '–'}</b>{g.d && <span style={{ color: g.dc, fontSize: 11, marginLeft: 6 }}>{g.d}</span>}</div>
          <div className={x.meter}><div style={{ width: `${Math.max(0, Math.min(100, g.fill ?? 0))}%`, opacity: g.v == null ? 0 : 1 }} /></div>
          <div className={x.tsub}><span>{g.sub}</span><span>{g.right}</span></div>
        </div>
      ))}
    </section>
  );
}

// ---- feed + holders ------------------------------------------------------------
function Feed({ rows }: { rows: FeedRow[] }) {
  if (!rows.length) return <div className={x.empty}>No trades of this size seen yet.</div>;
  return (
    <div className={x.scroll}>
      <div className={`${x.tr} ${x.feedRow} ${x.k} ${x.head}`}><span>time</span><span /><span className={x.num}>usd</span><span className={x.num}>mcap</span><span>who</span><span>wallet</span><span className={x.num} title="share of the wallet's bag this sale sold">sold</span></div>
      {rows.map((r) => {
        const sell = r.side === 'sell';
        const c = sell ? 'var(--sell)' : 'var(--buy)';
        const big = r.tags.some((t) => t === 'DEV' || t.startsWith('TOP') || t.startsWith('LB'));
        return (
          <div key={`${r.tx}${r.wallet}${r.side}${r.t}`} className={`${x.tr} ${x.feedRow}`} style={{ background: big && sell ? 'rgba(255,107,74,0.05)' : undefined }}>
            <a href={`https://solscan.io/tx/${r.tx}`} target="_blank" rel="noreferrer" style={{ color: 'var(--dim)' }}>{hhmmss(r.t)}</a>
            <span style={{ color: c, fontWeight: 700 }}>{sell ? 'S' : 'B'}</span>
            <span className={x.num} style={{ color: c }}>{usd(r.usd)}</span>
            <span className={x.num}>{usd(r.mcap)}</span>
            <span style={{ display: 'flex', gap: 3 }}>{r.tags.slice(0, 2).map((t) => <span key={t} className={x.tag} style={tagStyle(t)}>{t}</span>)}</span>
            <a className={x.wallet} href={`https://solscan.io/account/${r.wallet}`} target="_blank" rel="noreferrer">{short(r.wallet)}</a>
            <span className={x.num} style={{ color: r.bagSoldPct != null && r.bagSoldPct > 99 ? 'var(--sell)' : 'var(--text)' }}>{sell && r.bagSoldPct != null ? `${r.bagSoldPct.toFixed(0)}%` : ''}</span>
          </div>
        );
      })}
    </div>
  );
}

function Holders({ rows }: { rows: HolderRow[] }) {
  if (!rows.length) return <div className={x.empty}>No holder list yet.</div>;
  const maxP = Math.max(...rows.map((r) => r.pct), 0.1);
  return (
    <div className={x.scroll}>
      <div className={`${x.tr} ${x.holdRow} ${x.k} ${x.head}`}><span>#</span><span>wallet</span><span>who</span><span className={x.num}>%</span><span className={x.num}>Δ</span><span /></div>
      {rows.slice(0, 15).map((h) => (
        <div key={h.address} className={`${x.tr} ${x.holdRow}`}>
          <span style={{ color: 'var(--dim)' }}>{h.rank}</span>
          <a className={x.wallet} href={`https://solscan.io/account/${h.address}`} target="_blank" rel="noreferrer">{short(h.address)}</a>
          <span>{h.tag && <span className={x.tag} style={tagStyle(h.tag)}>{h.tag}</span>}</span>
          <span className={x.num} style={{ color: 'var(--bright)' }}>{h.pct.toFixed(2)}</span>
          <span className={x.num} style={{ color: dcol(h.d15m) }}>{sgn(h.d15m, 2)}</span>
          <div style={{ height: 6, background: 'var(--line2)' }}><div style={{ height: 6, width: `${(h.pct / maxP) * 100}%`, background: h.tag?.startsWith('LB') ? 'var(--c-launch)' : h.tag === 'DEV' ? 'var(--c-dev)' : 'var(--c-top)' }} /></div>
        </div>
      ))}
    </div>
  );
}

const barColor = (tag: string | null) => (tag === 'BUNDLE' ? 'var(--c-launch)' : tag === 'DEV' ? 'var(--c-dev)' : 'var(--c-top)');
const solscan = (a: string) => `https://solscan.io/account/${a}`;

function ChainHolders({ c }: { c: ChainSignals }) {
  if (!c.top.length) return <div className={x.empty}>No holder list yet.</div>;
  const maxP = Math.max(...c.top.map((r) => r.pct), 0.1);
  return (
    <div className={x.scroll}>
      <div className={`${x.tr} ${x.chainRow} ${x.k} ${x.head}`}><span>#</span><span>wallet</span><span>who</span><span className={x.num}>%</span><span className={x.num}>Δ 5m</span><span className={x.num}>Δ 15m</span></div>
      {c.top.slice(0, 15).map((h) => (
        <div key={h.address} className={`${x.tr} ${x.chainRow}`} style={{ backgroundImage: `linear-gradient(90deg, color-mix(in srgb, ${barColor(h.tag)} 14%, transparent) ${(h.pct / maxP) * 100}%, transparent 0)` }}>
          <span style={{ color: 'var(--dim)' }}>{h.rank}</span>
          <a className={x.wallet} href={solscan(h.address)} target="_blank" rel="noreferrer">{short(h.address)}</a>
          <span>{h.tag && <span className={x.tag} style={tagStyle(h.tag)}>{h.tag}</span>}</span>
          <span className={x.num} style={{ color: 'var(--bright)' }}>{h.pct.toFixed(2)}</span>
          <span className={x.num} style={{ color: dcol(h.d5m) }}>{h.d5m == null ? '–' : sgn(h.d5m, 2)}</span>
          <span className={x.num} style={{ color: dcol(h.d15m) }}>{h.d15m == null ? '–' : sgn(h.d15m, 2)}</span>
        </div>
      ))}
    </div>
  );
}

const HOW: Record<string, string> = { sold: 'sold', bought: 'bought', sent: 'sent out', received: 'received' };

function Moves({ c }: { c: ChainSignals | null }) {
  if (!c) return <div className={x.empty}>Reading balances from Solana…</div>;
  if (!c.moves.length) return <div className={x.empty}>No wallet has moved 0.1% of supply or more in the last 30 min of watching ({ago(c.watchingMs)} so far).</div>;
  return (
    <div className={x.scroll}>
      <div className={`${x.tr} ${x.moveRow} ${x.k} ${x.head}`}><span>time</span><span>wallet</span><span>who</span><span>did</span><span className={x.num}>supply</span><span className={x.num}>now</span></div>
      {c.moves.map((m) => (
        <div key={`${m.address}-${m.t}`} className={`${x.tr} ${x.moveRow}`}>
          <span style={{ color: 'var(--dim)' }}>{hhmmss(m.t)}</span>
          <a className={x.wallet} href={solscan(m.address)} target="_blank" rel="noreferrer">{short(m.address)}</a>
          <span>{m.tag && m.tag !== 'WALLET' && <span className={x.tag} style={tagStyle(m.tag)}>{m.tag}</span>}</span>
          <span style={{ color: m.deltaPct < 0 ? 'var(--sell)' : 'var(--buy)' }}>{HOW[m.how] ?? m.how}{m.all ? ' all' : ''}</span>
          <span className={x.num} style={{ color: dcol(m.deltaPct) }}>{sgn(m.deltaPct, 2)}%</span>
          <span className={x.num} style={{ color: 'var(--bright)' }}>{m.nowPct.toFixed(2)}%</span>
        </div>
      ))}
    </div>
  );
}

function LaunchBox({ c }: { c: ChainSignals | null }) {
  if (!c || c.launch.state === 'reading') return <div className={x.empty}>Reading the launch transactions from Solana…</div>;
  if (c.launch.state === 'unavailable') return <div className={x.empty}>{c.launch.reason}</div>;
  const L = c.launch.launch;
  const b = c.bundle;
  return (
    <div className={x.kv}>
      <span>created</span><span>{new Date(L.t0).toLocaleString([], { hour12: false })}</span>
      <span>creator</span><span><a className={x.wallet} href={solscan(L.creator)} target="_blank" rel="noreferrer">{short(L.creator)}</a> bought {L.creatorBoughtPct.toFixed(2)}%, holds {c.dev ? `${c.dev.pct.toFixed(2)}%` : '–'}</span>
      <span>first {L.windowS} s</span><span>{L.txs} transactions, {L.wallets.length} other wallets bought {b ? `${b.boughtPct.toFixed(1)}%` : '–'}</span>
      {b && (<><span>those wallets</span><span>hold {b.holdPct.toFixed(1)}% now · {b.soldOut} of {b.wallets} sold out{b.sellers5m ? ` · ${b.sellers5m} let go in 5 min` : ''}</span></>)}
    </div>
  );
}

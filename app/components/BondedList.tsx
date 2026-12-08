'use client';

import { useEffect, useMemo, useState } from 'react';
import type { BondedRow as Row0, BondKind } from '@/lib/bonded';
import type { ListSignal } from '@/lib/store';

type BondedRow = Row0 & { wallets: ListSignal | null };
import x from './x.module.css';

const POLL_MS = 10_000;

interface Resp {
  rows: BondedRow[];
  hours: number;
  coveredFrom: number | null;
  complete: boolean;
  pending: number;
  scanned: number;
  note: string | null;
}

const usd = (v: number | null | undefined) => {
  if (v == null || !Number.isFinite(v)) return '–';
  const a = Math.abs(v);
  if (a >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `$${(v / 1e3).toFixed(1)}k`;
  if (a >= 1e3) return `$${Math.round(v).toLocaleString('en-US')}`;
  return `$${v.toFixed(0)}`;
};
const ago = (ms: number) => (ms < 60e3 ? `${Math.max(0, Math.round(ms / 1000))}s` : ms < 3600e3 ? `${Math.round(ms / 60e3)}m` : `${Math.floor(ms / 3600e3)}h ${Math.round((ms % 3600e3) / 60e3)}m`);
const hhmm = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
const pctTxt = (v: number | null) => (v == null || !Number.isFinite(v) ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v) >= 1000 ? `${(Math.abs(v) / 100).toFixed(0)}x` : `${Math.abs(v).toFixed(0)}%`}`);
const pctCol = (v: number | null) => (v == null || Math.abs(v) < 0.5 ? 'var(--dim)' : v > 0 ? 'var(--buy)' : 'var(--sell)');
const sinceBond = (r: BondedRow) => (r.bondMcap && r.mcap != null ? ((r.mcap - r.bondMcap) / r.bondMcap) * 100 : null);

type Sort = 'new' | 'mcap' | 'vol' | 'since';
const SORTS: [Sort, string][] = [['new', 'newest'], ['mcap', 'mcap'], ['vol', 'vol 1h'], ['since', 'since bond']];
const KINDS: [BondKind, string, string][] = [
  ['standard', 'standard', 'Curve filled the usual way: about 85 SOL went into the new pool.'],
  ['nearzero', 'near-zero', 'Same migration, but the pool opened with almost no SOL in it (a few dollars of market cap).'],
  ['pair', 'other pairs', 'Paired with another token instead of SOL or USDC.'],
];

export function BondedList() {
  const [d, setD] = useState<Resp | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>('new');
  const [kind, setKind] = useState<BondKind>('standard');
  const [now, setNow] = useState(0); // set after each fetch; rows only render once data has arrived

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const r = await fetch('/api/bonded', { cache: 'no-store' });
        const j = await r.json();
        if (!stop) {
          if (r.ok) { setD(j); setErr(null); } else setErr(j.error ?? `HTTP ${r.status}`);
        }
      } catch (e) {
        if (!stop) setErr(String(e));
      }
      if (!stop) {
        setNow(Date.now());
        timer = setTimeout(tick, document.hidden ? POLL_MS * 3 : POLL_MS);
      }
    };
    tick();
    return () => { stop = true; clearTimeout(timer); };
  }, []);

  const counts = useMemo(() => {
    const c: Record<BondKind, number> = { standard: 0, nearzero: 0, pair: 0 };
    for (const r of d?.rows ?? []) c[r.kind]++;
    return c;
  }, [d]);

  const rows = useMemo(() => {
    const list = (d?.rows ?? []).filter((r) => r.kind === kind);
    const key: Record<Sort, (r: BondedRow) => number> = {
      new: (r) => r.bondedAt,
      mcap: (r) => r.mcap ?? -1,
      vol: (r) => r.vol1h ?? -1,
      since: (r) => sinceBond(r) ?? -Infinity,
    };
    return [...list].sort((a, b) => key[sort](b) - key[sort](a));
  }, [d, sort, kind]);

  const covered = d?.coveredFrom != null ? now - d.coveredFrom : null;

  return (
    <section className={x.p}>
      <div className={x.ph}>
        <b>Bonded</b>
        <span>pump.fun → PumpSwap · last {d?.hours ?? 24}h</span>
        <span className={x.right}>
          <span className={x.filters}>
            {KINDS.map(([k, label, tip]) => (
              <button key={k} title={tip} aria-pressed={kind === k} onClick={() => setKind(k)}>
                {label} {counts[k]}
              </button>
            ))}
          </span>
          <span className={x.filters}>
            {SORTS.map(([k, label]) => (
              <button key={k} aria-pressed={sort === k} onClick={() => setSort(k)}>{label}</button>
            ))}
          </span>
        </span>
      </div>
      <div className={x.bondStatus}>
        {!d && !err && <span>reading pump.fun graduations from Solana…</span>}
        {err && <span style={{ color: 'var(--sell)' }}>{err}</span>}
        {d && (
          <span>
            {d.complete
              ? `every graduation of the last ${d.hours}h`
              : covered != null
                ? `reading history: complete back to ${hhmm(d.coveredFrom!)} (${ago(covered)} of ${d.hours}h)`
                : 'reading the newest graduations…'}
            {d.pending > 0 && ` · ${d.pending} transactions left to read`}
          </span>
        )}
        {d?.note && <span style={{ color: 'var(--mark)' }}>{d.note}</span>}
      </div>
      <div className={x.scroll}>
        <div className={`${x.tr} ${x.bondRow} ${x.head} ${x.k}`}>
          <span>coin</span>
          <span className={x.num}>bonded</span>
          <span className={x.num}>at bond</span>
          <span className={x.num}>mcap</span>
          <span className={x.num}>since</span>
          <span className={x.num}>liq</span>
          <span className={x.num}>vol 1h</span>
          <span className={x.num}>b/s 1h</span>
          <span className={x.num}>5m</span>
          <span title="From our indexer: launch-bundle wallets, the dev and the top 20 holders, read every 15-60 s since the coin bonded. Let go = sold or sent away.">wallets</span>
        </div>
        {rows.map((r) => {
          const since = sinceBond(r);
          return (
            <a key={r.mint} href={`/c/${r.mint}`} className={`${x.tr} ${x.bondRow}`} title={r.missing ? 'CoinGecko has not listed this pool yet' : `numbers from ${ago(now - r.at)} ago`}>
              <span className={x.coin}>
                {r.img ? <img src={r.img} alt="" loading="lazy" /> : <i />}
                <b>{r.sym ? `$${r.sym}` : `${r.mint.slice(0, 4)}…${r.mint.slice(-4)}`}</b>
                <small>{r.name ?? (r.missing ? 'not on CoinGecko yet' : '')}{r.kind === 'pair' && r.quoteSym ? ` · /${r.quoteSym}` : ''}</small>
              </span>
              <span className={x.num}>{ago(now - r.bondedAt)}</span>
              <span className={x.num} style={{ color: 'var(--mute)' }}>{usd(r.bondMcap)}</span>
              <span className={x.num} style={{ color: 'var(--bright)' }}>{usd(r.mcap)}</span>
              <span className={x.num} style={{ color: pctCol(since) }}>{pctTxt(since)}</span>
              <span className={x.num}>{usd(r.liq)}</span>
              <span className={x.num}>{usd(r.vol1h)}</span>
              <span className={x.num}>
                {r.buys1h == null ? '–' : <><span style={{ color: 'var(--buy)' }}>{r.buys1h}</span>/<span style={{ color: 'var(--sell)' }}>{r.sells1h}</span></>}
              </span>
              <span className={x.num} style={{ color: pctCol(r.chg5m) }}>{pctTxt(r.chg5m)}</span>
              <span className={x.wallets} style={{ color: r.wallets?.tone === 'sell' ? 'var(--sell)' : 'var(--mute)' }}>
                {r.wallets?.state === 'dead' ? 'not followed' : r.wallets?.text ?? (r.wallets ? 'reading launch…' : '–')}
              </span>
            </a>
          );
        })}
        {d && !rows.length && <div className={x.empty}>No {KINDS.find((k) => k[0] === kind)?.[1]} graduations found yet.</div>}
      </div>
    </section>
  );
}

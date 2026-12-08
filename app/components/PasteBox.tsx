'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import x from './x.module.css';

const ADDR = /[1-9A-HJ-NP-Za-km-z]{32,44}/;

// Accepts a bare address or any link that contains one (GMGN, pump.fun, Dexscreener, Axiom …).
export function PasteBox({ initial = '', big = false }: { initial?: string; big?: boolean }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [bad, setBad] = useState(false);
  const go = (text: string) => {
    const m = text.trim().match(ADDR);
    if (!m) { setBad(true); return; }
    setBad(false);
    router.push(`/c/${m[0]}`);
  };
  return (
    <form className={x.paste} onSubmit={(e) => { e.preventDefault(); go(v); }} role="search">
      <label style={{ position: 'absolute', left: -9999 }} htmlFor="coin">Coin address</label>
      <input
        id="coin"
        value={v}
        autoFocus={big}
        spellCheck={false}
        autoComplete="off"
        placeholder="paste a coin address or link ⏎"
        aria-invalid={bad}
        style={bad ? { borderColor: 'var(--sell)' } : undefined}
        onChange={(e) => { setV(e.target.value); setBad(false); }}
        onPaste={(e) => { const t = e.clipboardData.getData('text'); if (ADDR.test(t)) { e.preventDefault(); setV(t.trim()); go(t); } }}
      />
    </form>
  );
}

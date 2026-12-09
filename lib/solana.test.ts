import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { alchemyUrl, base58Decode, cuOf, openingPrice, parseGraduation, PUMPSWAP } from './solana';

const fixture = (f: string) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8'));

describe('base58Decode', () => {
  it('decodes known values', () => {
    expect([...base58Decode('2g')]).toEqual([97]); // "a"
    expect([...base58Decode('1112')]).toEqual([0, 0, 0, 1]);
    expect(base58Decode(PUMPSWAP).length).toBe(32);
  });
  it('rejects non-base58', () => {
    expect(() => base58Decode('0OIl')).toThrow();
  });
});

describe('parseGraduation', () => {
  it('reads the coin, quote, pool and deposits from a real migration', () => {
    const tx = fixture('grad_tx.json');
    const g = parseGraduation(tx)!;
    expect(g).not.toBeNull();
    expect(g.sig).toBe(tx.transaction.signatures[0]);
    expect(g.t).toBe(tx.blockTime * 1000);
    // the coin is a pump.fun mint, the pool appears in the transaction's accounts
    const keys = tx.transaction.message.accountKeys.map((k: { pubkey: string }) => k.pubkey);
    expect(keys).toContain(g.pool);
    expect(keys).toContain(g.mint);
    const minted = new Set(tx.meta.postTokenBalances.map((b: { mint: string }) => b.mint));
    expect(minted.has(g.mint)).toBe(true);
    // the pool gets tokens and quote; at pump.fun's curve end that is a few hundred million tokens
    expect(Number(g.baseIn) / 1e6).toBeGreaterThan(1e8);
    expect(Number(g.quoteIn)).toBeGreaterThan(0);
  });
  it('gives a pump.fun-sized opening market cap for a SOL pair', () => {
    const g = parseGraduation(fixture('grad_tx.json'))!;
    const p = openingPrice(g, 9)!;
    const mcapSol = p * 1e9;
    expect(mcapSol).toBeGreaterThan(200);
    expect(mcapSol).toBeLessThan(1000);
  });
  it('ignores transactions without a pool creation', () => {
    expect(parseGraduation(fixture('nongrad_tx.json'))).toBeNull();
  });
  it('ignores failed transactions', () => {
    const tx = fixture('grad_tx.json');
    expect(parseGraduation({ ...tx, meta: { ...tx.meta, err: { InstructionError: [0, 'x'] } } })).toBeNull();
  });
});

describe('alchemyUrl', () => {
  it('keeps a full URL and builds one from a bare key', () => {
    expect(alchemyUrl('https://solana-mainnet.g.alchemy.com/v2/abc\n')).toBe('https://solana-mainnet.g.alchemy.com/v2/abc');
    expect(alchemyUrl(' abc ')).toBe('https://solana-mainnet.g.alchemy.com/v2/abc');
    expect(alchemyUrl('  ')).toBe('');
  });
  it('prices calls in compute units, unknown methods at the top rate', () => {
    expect(cuOf('getMultipleAccounts')).toBe(20);
    expect(cuOf('getTransaction')).toBe(40);
    expect(cuOf('somethingNew')).toBe(40);
  });
});

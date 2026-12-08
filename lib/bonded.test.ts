import { describe, expect, it } from 'vitest';
import { bondMcapUsd, kindOf, ttlMs } from './bonded';
import { USDC, WSOL, type Graduation } from './solana';

const grad = (quote: string, baseIn: number, quoteIn: number): Graduation => ({
  mint: 'M', quote, pool: 'P', sig: 'S', t: 0, baseIn: String(baseIn), quoteIn: String(quoteIn),
});

describe('bonded helpers', () => {
  // a standard graduation: 206.9M tokens (6 decimals) and 84.99 SOL go into the pool
  const standard = grad(WSOL, 206_900_000e6, 84.99e9);

  it('market cap at bond from the opening deposit (SOL pair)', () => {
    // 84.99 / 206.9M SOL per token x 1B tokens = ~410.8 SOL
    expect(bondMcapUsd(standard, 100)).toBeCloseTo(41_077, -1);
    expect(bondMcapUsd(standard, null)).toBeNull();
  });

  it('market cap at bond for a USDC pair, none for other pairs', () => {
    expect(bondMcapUsd(grad(USDC, 200_000_000e6, 12_000e6), null)).toBeCloseTo(60_000, 0);
    expect(bondMcapUsd(grad('OtherMint', 200_000_000e6, 1e9), 100)).toBeNull();
  });

  it('kind: standard, near-zero pool, other pair', () => {
    expect(kindOf(standard)).toBe('standard');
    expect(kindOf(grad(WSOL, 206_900_000e6, 0.05e9))).toBe('nearzero');
    expect(kindOf(grad(USDC, 200_000_000e6, 12_000e6))).toBe('standard');
    expect(kindOf(grad(USDC, 200_000_000e6, 5e6))).toBe('nearzero');
    expect(kindOf(grad('OtherMint', 200_000_000e6, 1e9))).toBe('pair');
  });

  it('refresh interval grows with age; pools CoinGecko lacks are retried', () => {
    expect(ttlMs(5 * 60_000)).toBe(60_000);
    expect(ttlMs(2 * 3600_000)).toBe(3 * 60_000);
    expect(ttlMs(12 * 3600_000)).toBe(10 * 60_000);
    expect(ttlMs(5 * 60_000, true)).toBe(30_000);
    expect(ttlMs(30 * 60_000, true)).toBe(5 * 60_000);
  });
});

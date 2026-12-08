// CoinGecko client, server only. Demo keys (CG-…) go to api.coingecko.com, paid keys to pro-api.
// Every call is counted against a daily cap so a bug can't burn the monthly credits.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';

export type Plan = 'demo' | 'pro';

export class CgError extends Error {
  constructor(public status: number, message: string, public path: string) {
    super(message);
  }
  // 401 on a plan-gated endpoint: the feature needs the Analyst key, not a broken request.
  get needsPaidPlan() {
    return this.status === 401 && /Analyst|PRO API|subscribers/i.test(this.message);
  }
}

let cached: { key: string; plan: Plan; base: string } | null = null;

export function cgConfig() {
  if (cached) return cached;
  let key = process.env.COINGECKO_API_KEY?.trim() ?? '';
  if (!key) {
    // Local development: read the key file (never printed, never committed).
    const file = process.env.COINGECKO_KEY_FILE || `${homedir()}/code/copy-trading/secrets/coingecko.key`;
    try { key = readFileSync(file, 'utf8').trim(); } catch { key = ''; }
  }
  if (!key) throw new Error('COINGECKO_API_KEY is not set');
  const plan: Plan = (process.env.COINGECKO_PLAN as Plan) || (key.startsWith('CG-') ? 'demo' : 'pro');
  cached = { key, plan, base: plan === 'demo' ? 'https://api.coingecko.com/api/v3' : 'https://pro-api.coingecko.com/api/v3' };
  return cached;
}

const usage = { day: '', calls: 0 };
export function cgUsage() {
  return { ...usage, cap: dailyCap() };
}
function dailyCap() {
  return parseInt(process.env.COINGECKO_DAILY_CALL_CAP || '3000', 10);
}

export async function cg<T = unknown>(path: string): Promise<T> {
  const { key, plan, base } = cgConfig();
  const day = new Date().toISOString().slice(0, 10);
  if (usage.day !== day) { usage.day = day; usage.calls = 0; }
  if (usage.calls >= dailyCap()) throw new CgError(429, `daily call cap ${dailyCap()} reached`, path);
  usage.calls++;
  const res = await fetch(base + path, {
    headers: { [plan === 'demo' ? 'x-cg-demo-api-key' : 'x-cg-pro-api-key']: key, accept: 'application/json' },
    cache: 'no-store',
  });
  const text = await res.text();
  let body: unknown = null;
  try { body = JSON.parse(text); } catch { /* not JSON */ }
  if (!res.ok) {
    const b = body as { status?: { error_message?: string }; error?: string } | null;
    throw new CgError(res.status, String(b?.status?.error_message ?? b?.error ?? text).slice(0, 300), path);
  }
  return body as T;
}

// Run a call; a plan-gated 401 becomes null so the page can show "needs the Analyst key".
export async function cgOptional<T>(path: string): Promise<{ data: T | null; gated: boolean }> {
  try {
    return { data: await cg<T>(path), gated: false };
  } catch (e) {
    if (e instanceof CgError && e.needsPaidPlan) return { data: null, gated: true };
    throw e;
  }
}

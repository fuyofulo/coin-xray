import type { NextRequest } from 'next/server';
import { CgError, cgUsage } from '@/lib/coingecko';
import { DEMO_COIN, demoXray } from '@/lib/demo';
import { loadXray } from '@/lib/source';

// One snapshot of the X-ray for a coin (the live page will stream these).
export async function GET(req: NextRequest, ctx: RouteContext<'/api/xray/[coin]'>) {
  const { coin } = await ctx.params;
  const min = Math.max(0, Number(req.nextUrl.searchParams.get('min')) || 0);
  if (coin === DEMO_COIN) return Response.json({ ...demoXray(Date.now()), usage: cgUsage() });
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(coin)) return Response.json({ error: 'not a Solana address' }, { status: 400 });
  try {
    const { meta, xray } = await loadXray(coin, { feedMinUsd: min });
    return Response.json({ meta, xray, usage: cgUsage() });
  } catch (e) {
    const status = e instanceof CgError ? e.status : 500;
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: status === 404 ? 404 : 502 });
  }
}

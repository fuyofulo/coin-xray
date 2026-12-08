import { after } from 'next/server';
import { cgUsage } from '@/lib/coingecko';
import { bondedSnapshot, refreshLive, syncBonded } from '@/lib/bonded';
import { rpcUsage } from '@/lib/solana';
import { indexerStatus, listSignals } from '@/lib/store';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Every pump.fun coin that bonded in the last 24 h, with live numbers. Each call also moves the Solana scan and the
// CoinGecko refresh forward a little; the history fill keeps going after the reply. The wallets column comes from
// the indexer's store when it is running.
export async function GET() {
  let note: string | null = null;
  await Promise.race([syncBonded(2500).catch((e) => { note = `solana: ${e.message}`; }), wait(3000)]);
  await Promise.race([refreshLive(2).catch((e) => { note = `coingecko: ${e.message}`; }), wait(4000)]);
  after(() => syncBonded(25_000).catch(() => undefined));
  const snap = bondedSnapshot();
  const sig = listSignals();
  const rows = snap.rows.map((r) => ({ ...r, wallets: sig[r.mint] ?? null }));
  return Response.json({ ...snap, rows, indexer: indexerStatus(), note, usage: cgUsage(), rpc: rpcUsage });
}

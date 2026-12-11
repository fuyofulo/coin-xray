// One trade in the coin, whatever its source (REST history or the live stream).
export interface Trade {
  t: number; // ms since epoch
  wallet: string; // transaction sender
  side: 'buy' | 'sell';
  tokens: number; // coin amount (normalized, not raw units)
  usd: number; // trade value in USD
  priceUsd: number; // coin price in USD at this trade
  tx: string;
  pool: string;
}

// One row of CoinGecko's top holders for the coin.
export interface Holder {
  address: string;
  amount: number; // normalized coin amount
  pct: number; // share of total supply, 0-100
  label?: string | null;
}

export interface XrayInput {
  now: number; // ms
  supply: number; // normalized total supply
  dev: string | null; // developer_address from token info
  poolTokens: number | null; // coin amount sitting in the pool / bonding curve
  poolAddresses: string[]; // addresses never counted as holders
  holders: Holder[]; // CoinGecko top holders, any order
  holderCount: number | null; // token info holders.count
  holderCountAgo15m: number | null; // from the holders chart or our own snapshot
  trades: Trade[]; // every trade we have since launch, any order
  candles?: { t: number; close: number; open?: number; high?: number; low?: number }[]; // 1-minute price candles (USD); fill the chart where we have no trades
  launchBuyers?: number; // how many first buyers count as "launch buyers" (default 50)
  repeatTrades?: number; // trades in one hour that make a wallet "repeat" (default 10)
  feedSize?: number; // rows in the trades feed (default 40)
  feedMinUsd?: number; // smallest trade shown in the feed (default 0)
  athPriceUsd?: number | null; // highest price since the pool opened (candle highs); wins when higher than what trades show
  historyComplete?: boolean; // false when we only hold trades since we started watching (free key)
  devHoldPct?: number | null; // dev share from token info; wins over the trade-based estimate
  poolStats?: { vol1h: number | null; buys5m: number | null; sells5m: number | null }; // pool totals; win over our own counts
  launchWallets?: string[]; // launch bundle read from the chain, largest first; wins over "first buyers by trade"
  balances?: Record<string, number>; // owner → coin amount now, from our own chain read; wins over trade sums
  chain?: ChainSignals | null; // holder signals from our own chain reads, passed through
}

export type GroupKey = 'pool' | 'launch' | 'top' | 'dev' | 'rest';

export interface Group {
  key: GroupKey;
  pct: number; // share of supply now, 0-100
  d5m: number; // change in percentage points over 5 min
  d15m: number; // change in percentage points over 15 min
}

export interface Flow {
  from: GroupKey;
  to: GroupKey;
  pct: number; // percentage points of supply, pro-rata estimate
}

export interface Minute {
  t: number; // minute start, ms
  mcap: number; // close market cap, USD
  open: number; // market cap at the minute's open (the previous close when we saw its trades)
  high: number;
  low: number;
  buyUsd: number;
  sellUsd: number;
  // share of supply each group held at the minute's close, rebuilt from trades backwards from now
  // (today's group membership; transfers are not trades). null before the first trade we have.
  supply: Record<GroupKey, number> | null;
  // share of supply each tracked wallet (Xray.walletOrder) held at the minute's close, same rebuild
  wallets?: number[] | null;
}

export interface Mark {
  t: number;
  minute: number; // index into minutes
  label: string; // e.g. "DEV -4.6%" or "TOP2·5·8 -2.8%"
  pct: number; // share of supply sold
  sells: Trader[]; // largest first
}

// one wallet's side of a big move within a minute
export interface Trader { wallet: string; tag: string | null; group: GroupKey; pct: number }

// big buys: one wallet buying at least markMinPct of supply within a minute
export interface BuyMark {
  t: number;
  minute: number; // index into minutes
  pct: number; // share of supply bought
  buys: Trader[]; // largest first
}

export interface FeedRow {
  t: number;
  side: 'buy' | 'sell';
  usd: number;
  mcap: number;
  tags: string[]; // DEV, LB#n, TOPn, RPT, NEW (most important first)
  wallet: string;
  bagSoldPct: number | null; // sells only: share of the wallet's bag sold, null when unknown
  tx: string;
}

export interface HolderRow {
  rank: number; // rank among non-pool holders
  address: string;
  tag: string | null; // DEV / LB#n
  pct: number;
  d15m: number; // percentage points from trades in the last 15 min
}

export interface Tiles {
  topSold5mPct: number; // supply sold by current top-10 holders in 5 min
  launchHoldPct: number | null; // null when we don't have trades since launch
  devHoldPct: number | null; // null when the dev is unknown
  repeatVol1hPct: number | null; // null when no volume in the hour
  newBuyers15m: number | null; // null when we don't have trades since launch
  holdersDelta15m: number | null;
}

export interface Stats {
  mcap: number | null;
  mcapChange5mPct: number | null;
  ath: number | null;
  vol1h: number;
  buys5m: number;
  sells5m: number;
  holders: number | null;
  holdersDelta15m: number | null;
  lastTradeAgoMs: number | null;
  firstTrade: number | null; // ms, earliest trade we have
}

export interface Xray {
  stats: Stats;
  minutes: Minute[];
  marks: Mark[];
  buyMarks: BuyMark[];
  groups: Group[];
  flows15m: Flow[];
  tiles: Tiles;
  feed: FeedRow[];
  topHolders: HolderRow[];
  launchBuyerWallets: string[];
  chain: ChainSignals | null; // holder signals from our own Solana reads
  walletOrder: string[]; // addresses behind Minute.wallets, in order (the supply map's tracked wallets)
  notes: string[]; // data caveats to show in the page footer
}

// ---- holder signals from our own Solana reads (lib/chain.ts → lib/holders.ts) ----

// Token balances of the wallets we track, by owner, at one moment.
export interface Snap {
  t: number; // ms
  bal: Record<string, number>; // owner → coin amount across the token accounts we read
}

export interface LaunchWallet {
  owner: string;
  accounts: string[]; // token accounts that received coins at launch
  boughtPct: number; // share of supply received in the first seconds
}

// Who got the coin in its first seconds, read once from the chain.
export interface Launch {
  t0: number; // ms, the create transaction
  creator: string; // fee payer of the create transaction
  creatorAccounts: string[];
  creatorBoughtPct: number;
  curve: string | null; // bonding curve (holds the unsold supply, not a wallet)
  windowS: number; // seconds after create counted as launch
  wallets: LaunchWallet[]; // everyone else who got coins in that window, largest first
  txs: number; // transactions read
}

export type LaunchState =
  | { state: 'reading' }
  | { state: 'ready'; launch: Launch }
  | { state: 'unavailable'; reason: string };

export interface WalletMove {
  t: number; // ms, when we saw it
  address: string;
  tag: string; // DEV, BUNDLE, TOPn
  deltaPct: number; // change in share of supply (negative = out)
  nowPct: number;
  how: 'sold' | 'sent' | 'bought' | 'received'; // sold/bought when its trades explain at least half of it
  all: boolean; // wallet went to ~0
}

export interface Window2 { d5m: number | null; d15m: number | null } // null until we have watched that long

export interface ChainSignals {
  watchingMs: number; // since our first snapshot
  lastSnapAgoMs: number;
  top10: Window2 & { pct: number; out5m: number | null; sellers5m: number | null; out15m: number | null; sellers15m: number | null };
  biggest: (Window2 & { address: string; tag: string | null; pct: number; dropIfSoldPct: number | null }) | null;
  bundle: (Window2 & { wallets: number; boughtPct: number; holdPct: number; soldOut: number; sellers5m: number | null }) | null;
  launch: LaunchState;
  dev: (Window2 & { address: string; pct: number; boughtPct: number | null }) | null;
  top: (Window2 & { rank: number; address: string; pct: number; tag: string | null })[];
  moves: WalletMove[]; // newest first
}

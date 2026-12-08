# Coin X-ray: where every number comes from

All data is CoinGecko on-chain data (GeckoTerminal). Base URL `https://pro-api.coingecko.com/api/v3`, network `solana`.
The calculations live in `lib/signals.ts` (pure, tested in `lib/signals.test.ts`).

## Inputs

| Input | Source | When |
|---|---|---|
| Trades since launch | REST `GET /onchain/networks/solana/tokens/{coin}/trades/range?from&to&per_page=300&cursor` (all pools, ≤30-day window) | once at page open |
| New trades | WebSocket `OnchainTrade` (G2), `set_pools` on the coin's pool(s), ~0.1 s | live |
| Dev wallet, holder count, launchpad status | REST `GET /onchain/networks/solana/tokens/{coin}/info` → `developer_address`, `holders.count`, `launchpad_details` | open + every 60 s |
| Supply | REST `GET /onchain/networks/solana/tokens/{coin}?include=top_pools` → `normalized_total_supply`, top pool | open + every 60 s |
| Pool, price, pool totals | REST `GET /onchain/networks/solana/pools/{pool}` → `reserve_in_usd`, `base_token_price_usd`, `volume_usd.h1`, `transactions.m5` | every refresh |
| Top holders | REST `GET /onchain/networks/solana/tokens/{coin}/top_holders?holders=40` | open + every 30 s |
| Holder count 15 min ago | REST holders chart `GET /onchain/networks/solana/tokens/{coin}/holders_chart`, else our own snapshot | open + every 60 s |
| Pool buy/sell counts (home list) | WebSocket `OnchainPoolStats` (G5) | live |
| New graduates (home list) | WebSocket `OnchainNewToken` (G4), `launchpad_graduated` | live |

A trade = sender wallet, buy/sell, coin amount, USD value, USD price, time. REST and stream trades are merged by tx + wallet + side + amount.

## Groups (who holds the supply)

- **pool**: the pool's coin balance / supply. Checked 8 Dec: the pool endpoint has no `base_token_balance`, so the balance is the pool's row in top holders (Analyst key), or else estimated as `reserve_in_usd / 2 / price` (a PumpSwap pool holds equal value on both sides) and marked as an estimate. Any top-holder row with the same amount (±0.5%) is the pool and is never counted as a holder.
- **dev**: `developer_address`.
- **launch buyers**: the first 50 wallets to buy, dev excluded.
- **top holders**: the 10 largest non-pool holders, minus dev and launch buyers (they stay in their own group).
- **everyone else**: 100 − the others.

Balance of a wallet = CoinGecko's top-holder amount when listed, otherwise its net trades (buys − sells).

## The page

| Panel | Number | Calculation |
|---|---|---|
| Strip | mcap | last trade price × supply |
| | mcap 5m % | last price vs price at the last trade 5 min ago |
| | ath | highest trade price × supply |
| | liq | pool `reserve_in_usd` |
| | vol 1h | sum of trade USD, last 60 min |
| | b/s 5m | buy and sell counts, last 5 min |
| | holders (+15m) | `holders.count`, minus the count 15 min ago |
| | last trade | now − newest trade time |
| Chart | mcap line | 1-minute close price × supply, last 180 min |
| | buy/sell bars | buy and sell USD per minute |
| | markers | one wallet selling ≥ 0.5% of supply within a minute; label = its tag (DEV, TOPn, LB#n, else BIG) and the share sold; several in one minute merge (TOP2·5·8 −2.8%) |
| Supply map | now | the groups above |
| | 5m / 15m | net trades of each group's wallets in the window, in % of supply; the pool takes the other side of every trade, so the changes add to zero |
| | flows 15m | **estimate**: each losing group's loss is split over the gaining groups in proportion to their gains (trades go through the pool, so who sold to whom is not observable) |
| Tiles | top 10 sold 5m | coins sold by the current top 10 holders in 5 min / supply |
| | launch buyers hold | launch group now |
| | dev holds | dev group now |
| | repeat volume 1h | USD from wallets with ≥ 10 trades in the hour / all USD in the hour |
| | new buyers 15m | wallets whose first trade in the coin is a buy in the last 15 min |
| | holders 15m | as in the strip |
| | typical | median of the same number on recent graduates at the same age (needs a sample job; not built yet) |
| Trades | tag | DEV, LB#n (launch buyer n), TOPn (holder rank n), RPT (≥ 10 trades in the hour up to this trade), NEW (its first trade) |
| | bag sold | sell amount / the wallet's trade balance just before; blank when it holds more than it ever bought (coins arrived by transfer) |
| Top holders | %, Δ15m | top-holder `percentage`; net trades in the last 15 min |

## Known limits (shown in the footer)

- Transfers between wallets are not trades: wallets outside the top 40 are measured by trades only.
- "Launch buyers", "new" and "bag sold" need trades from launch. Step 0 checks whether `trades/range` includes the pump.fun bonding-curve trades before graduation.
- The stream's `to` is the pool's base token; for pump.fun pools that is the coin (checked in Step 0).

## Step 0 checks (with the key)

1. `trades/range` on a coin graduated today: are curve trades there, from the first block?
2. `top_holders`: does the pool show up, and under which address?
3. `info.developer_address` on fresh pump.fun coins.
4. WebSocket G2 on a PumpSwap pool: fields, delay, base token.
5. Credits used per coin-hour.

## Free (Demo) key mode, checked 8 Dec

Works: token info, token data, pool, pool OHLCV (minute), pool trades (latest 300). Locked (401, Analyst): top holders, holders chart, trades by time range, token trades, wallet trades; the WebSocket needs a paid plan.

On the free key the X-ray:
- polls the pool's latest trades and keeps every trade it has seen since the page started watching;
- takes the 1-hour volume and 5-minute buy/sell counts from the pool's own totals, and the dev's share from token info;
- fills the chart from minute candles;
- shows no launch buyers, no "new buyer" tags and no top holders (these need trades since launch and the holder list), and says so on the page.

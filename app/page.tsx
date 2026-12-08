import { BondedList } from './components/BondedList';
import { PasteBox } from './components/PasteBox';
import x from './components/x.module.css';

export default function Home() {
  return (
    <div className={x.page}>
      <header className={x.bar}>
        <span className={x.logo}>X-RAY<i>_</i></span>
      </header>
      <main className={x.homeWide}>
        <div className={x.intro}>
          <div>
            <h1>See what the wallets inside a coin are doing.</h1>
            <p>
              Every pump.fun coin that bonded in the last 24 hours, live. Open one to see who holds the supply, big-holder and dev
              sales on the chart, repeat-wallet volume, and every trade tagged by who made it. It shows what wallets did; it
              doesn&apos;t predict.
            </p>
          </div>
          <PasteBox big />
        </div>
        <BondedList />
        <div className={x.foot}>
          <span>Graduations read from Solana (PumpSwap pool creation). Prices, volume and trades: CoinGecko on-chain data.</span>
          <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Data by CoinGecko</a>
        </div>
      </main>
    </div>
  );
}

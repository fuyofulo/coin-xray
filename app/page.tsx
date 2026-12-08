import { PasteBox } from './components/PasteBox';
import x from './components/x.module.css';

export default function Home() {
  return (
    <div className={x.page}>
      <header className={x.bar}>
        <span className={x.logo}>X-RAY<i>_</i></span>
      </header>
      <main className={x.home}>
        <h1>See what the wallets inside a coin are doing.</h1>
        <p>
          Paste any pump.fun coin. Coin X-ray shows who holds the supply and how that is shifting, big-holder and dev sales on the chart,
          repeat-wallet volume, and every trade tagged by who made it. Live, from CoinGecko on-chain data. It shows what wallets did; it
          doesn&apos;t predict.
        </p>
        <PasteBox big />
        <div className={x.examples}>
          <span className={x.k}>example</span>
          <a href="/c/wjtfbqJa2fGybxjmL7gqft2fW8S7mBRnx6aXDNTpump">$SATINU · Satoshi Inu</a>
        </div>
      </main>
    </div>
  );
}

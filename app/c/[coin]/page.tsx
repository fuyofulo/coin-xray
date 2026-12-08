import { Suspense } from 'react';
import { Terminal } from '../../components/Terminal';
import x from '../../components/x.module.css';

async function CoinTerminal({ params }: { params: PageProps<'/c/[coin]'>['params'] }) {
  const { coin } = await params;
  return <Terminal coin={coin} />;
}

// The shell renders at once; the coin streams in (params are request data).
export default function CoinPage({ params }: PageProps<'/c/[coin]'>) {
  return (
    <Suspense
      fallback={
        <div className={x.page}>
          <header className={x.bar}><span className={x.logo}>X-RAY<i>_</i></span></header>
        </div>
      }
    >
      <CoinTerminal params={params} />
    </Suspense>
  );
}

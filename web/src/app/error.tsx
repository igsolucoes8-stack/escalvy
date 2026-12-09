'use client';

import Link from 'next/link';

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="center-page">
      <div className="auth-card" style={{ textAlign: 'center' }}>
        <div className="logo" style={{ margin: '0 auto 20px' }}>E</div>
        <h1>Algo deu errado</h1>
        <p className="lead">Não foi possível carregar esta tela. Seus dados estão seguros. Tente de novo.</p>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button type="button" className="btn primary lg" onClick={() => reset()}>
            Tentar de novo
          </button>
          <Link className="btn tint lg" href="/app">
            Início
          </Link>
        </div>
      </div>
    </main>
  );
}

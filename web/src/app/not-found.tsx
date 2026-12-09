import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="center-page">
      <div className="auth-card" style={{ textAlign: 'center' }}>
        <div className="logo" style={{ margin: '0 auto 20px' }}>E</div>
        <h1>Página não encontrada</h1>
        <p className="lead">O endereço pode ter mudado ou a pessoa ou escala já não existe.</p>
        <Link className="btn primary lg" href="/app">
          Voltar ao início
        </Link>
      </div>
    </main>
  );
}

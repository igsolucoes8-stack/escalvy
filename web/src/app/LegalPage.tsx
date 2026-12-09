import Link from 'next/link';

// Moldura das páginas legais (Termos e Privacidade). Texto provisório até a revisão jurídica.
export default function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <main className="center-page" style={{ alignItems: 'start' }}>
      <article className="auth-card legal">
        <div className="logo">E</div>
        <h1>{title}</h1>
        <p className="lead">Atualizado em {updated}</p>
        <div className="msg" role="note" style={{ marginBottom: 20 }}>
          Versão provisória, ainda em revisão jurídica. Pode mudar antes da abertura comercial.
        </div>
        {children}
        <p style={{ marginTop: 28, textAlign: 'center' }}>
          <Link href="/login">Voltar</Link>
          {' · '}
          <Link href="/termos">Termos de uso</Link>
          {' · '}
          <Link href="/privacidade">Privacidade</Link>
        </p>
      </article>
    </main>
  );
}

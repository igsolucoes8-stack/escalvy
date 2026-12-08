// npm run test:email -- seu@email.com — envia um convite de teste de verdade pelo Resend.
// Lê RESEND_API_KEY e EMAIL_FROM do arquivo web/.env.local.
import { emailConfigured, sendInviteEmail } from '../src/lib/email';

async function main(): Promise<number> {
  try {
    process.loadEnvFile('.env.local');
  } catch {
    /* sem .env.local: vale o que já está no ambiente */
  }
  const to = process.argv[2];
  if (!to || !to.includes('@')) {
    console.error('Uso: npm run test:email -- seu@email.com');
    return 2;
  }
  if (!emailConfigured()) {
    console.error('Faltam RESEND_API_KEY e/ou EMAIL_FROM no arquivo web/.env.local.');
    return 2;
  }
  const ok = await sendInviteEmail({
    to,
    orgName: 'Loja Modelo (teste)',
    inviterName: 'Equipe de teste',
    link: 'http://localhost:3000/convite/00000000-0000-4000-8000-000000000000',
  });
  console.log(ok ? `✓ E-mail enviado para ${to}. Confira a caixa de entrada (e o spam).` : '✖ O envio falhou (veja a linha "[email]" acima).');
  return ok ? 0 : 1;
}

main().then((code) => process.exit(code));

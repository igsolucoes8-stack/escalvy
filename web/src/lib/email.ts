// Envio de e-mail pelo Resend (https://resend.com). É opcional: sem RESEND_API_KEY nada é enviado
// e o app mostra o link do convite para copiar ou mandar pelo WhatsApp.

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

export function emailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM;
}

export async function sendInviteEmail(opts: { to: string; orgName: string; inviterName: string; link: string }): Promise<boolean> {
  if (!emailConfigured()) return false;
  const org = esc(opts.orgName);
  const who = esc(opts.inviterName);
  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1d1d1f">
<div style="max-width:480px;margin:0 auto;padding:32px 20px">
  <div style="background:#fff;border-radius:24px;padding:32px">
    <div style="width:48px;height:48px;border-radius:14px;background:#0071e3;color:#fff;font-weight:800;line-height:48px;text-align:center;margin-bottom:20px">E</div>
    <h1 style="font-size:22px;margin:0 0 8px">Você foi convidado</h1>
    <p style="font-size:16px;line-height:1.5;color:#6e6e73;margin:0 0 24px"><b style="color:#1d1d1f">${who}</b> convidou você para a escala de trabalho de <b style="color:#1d1d1f">${org}</b>.</p>
    <a href="${esc(opts.link)}" style="display:inline-block;background:#0071e3;color:#fff;text-decoration:none;font-weight:600;padding:14px 28px;border-radius:999px">Aceitar convite</a>
    <p style="font-size:13px;color:#86868b;margin:24px 0 0;line-height:1.5">Use o mesmo e-mail que recebeu esta mensagem. O convite vale por 7 dias. Se você não esperava por isso, pode ignorar.</p>
  </div>
</div></body></html>`;

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM,
        to: [opts.to],
        subject: `${opts.inviterName} convidou você para a escala de ${opts.orgName}`,
        html,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      // O corpo do erro do Resend explica o motivo (domínio não verificado, destinatário não permitido…) e não contém a chave.
      const body = await res.text().catch(() => '');
      console.warn(`[email] o Resend recusou o envio (HTTP ${res.status}): ${body.slice(0, 300)}`);
    }
    return res.ok;
  } catch (err) {
    console.warn('[email] falha ao chamar o Resend:', err instanceof Error ? err.message : String(err));
    return false;
  }
}

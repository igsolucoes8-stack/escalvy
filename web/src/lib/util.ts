// Só aceita caminhos internos como destino de redirecionamento (evita redirecionar para outro site).
export function safeNext(value: FormDataEntryValue | string | null | undefined, fallback = '/app'): string {
  const s = String(value ?? '');
  return s.startsWith('/') && !s.startsWith('//') && !s.includes('\\') ? s : fallback;
}

// Traduz as mensagens de erro mais comuns do Supabase Auth.
export function traduzErroAuth(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('invalid login credentials')) return 'E-mail ou senha incorretos.';
  if (m.includes('email not confirmed')) return 'Confirme seu e-mail antes de entrar: enviamos um link para você.';
  if (m.includes('already registered') || m.includes('already been registered')) return 'Este e-mail já tem cadastro. Use a aba “Entrar”.';
  if (m.includes('password should be at least') || m.includes('weak password')) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (m.includes('rate limit') || m.includes('too many')) return 'Muitas tentativas. Aguarde alguns minutos e tente de novo.';
  if (m.includes('invalid email') || m.includes('unable to validate email')) return 'E-mail inválido.';
  return 'Não foi possível concluir. Tente novamente.';
}

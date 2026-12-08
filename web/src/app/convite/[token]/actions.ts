'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

export type AcceptState = { error?: string } | undefined;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// O segundo argumento (estado anterior) é exigido pela assinatura do useActionState.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function acceptInvite(token: string, _prev: AcceptState): Promise<AcceptState> {
  if (!UUID.test(token)) return { error: 'Convite inválido.' };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('accept_invitation', { p_token: token });
  if (error || !data) {
    const m = error?.message ?? '';
    if (m.includes('outro e-mail')) return { error: 'Este convite foi enviado para outro e-mail. Entre com o e-mail que recebeu o convite.' };
    return { error: 'Convite inválido ou expirado. Peça um novo convite.' };
  }
  (await cookies()).set('org_id', data as string, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 * 60 * 24 * 365 });
  redirect('/app');
}

'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

export type FormState = { error?: string } | undefined;

const ATIVIDADES = ['comercio', 'autorizada', 'industria', 'servicos', 'outra'];

export async function createCompany(_prev: FormState, fd: FormData): Promise<FormState> {
  const name = String(fd.get('name') ?? '').trim();
  const activity = String(fd.get('activity') ?? 'comercio');
  if (name.length < 2) return { error: 'Informe o nome da empresa.' };
  if (!ATIVIDADES.includes(activity)) return { error: 'Tipo de atividade inválido.' };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_organization', { p_name: name, p_activity: activity });
  if (error || !data) return { error: 'Não foi possível criar a empresa. Tente novamente.' };

  (await cookies()).set('org_id', data as string, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 * 60 * 24 * 365 });
  redirect('/app');
}

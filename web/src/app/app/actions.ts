'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

// Troca a empresa ativa. Só aceita empresas em que o usuário tem vínculo (o RLS confere).
export async function switchOrg(fd: FormData) {
  const id = String(fd.get('org') ?? '');
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data } = await supabase.from('memberships').select('organization_id').eq('user_id', user.id).eq('organization_id', id).maybeSingle();
  if (data) {
    (await cookies()).set('org_id', id, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 * 60 * 24 * 365 });
  }
  redirect('/app');
}

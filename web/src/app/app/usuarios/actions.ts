'use server';

import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { getContext } from '@/lib/context';
import { createClient } from '@/lib/supabase/server';
import { sendInviteEmail } from '@/lib/email';

export type InviteState = { error?: string; ok?: string; link?: string } | undefined;

const ROLES = ['admin', 'manager', 'hr', 'employee'];

export async function inviteUser(_prev: InviteState, fd: FormData): Promise<InviteState> {
  const ctx = await getContext();
  if (!ctx.canManageUsers) return { error: 'Você não tem permissão para convidar usuários.' };

  const email = String(fd.get('email') ?? '').trim().toLowerCase();
  const role = String(fd.get('role') ?? '');
  if (!/^\S+@\S+\.\S+$/.test(email)) return { error: 'Informe um e-mail válido.' };
  if (!ROLES.includes(role)) return { error: 'Escolha um papel.' };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('invitations')
    .insert({ organization_id: ctx.orgId, email, role, invited_by: ctx.userId })
    .select('token')
    .single();
  if (error || !data) return { error: 'Não foi possível criar o convite.' };

  const h = await headers();
  const origin = `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('host')}`;
  const link = `${origin}/convite/${data.token}`;
  const sent = await sendInviteEmail({ to: email, orgName: ctx.orgName, inviterName: ctx.fullName, link });
  revalidatePath('/app/usuarios');
  let aviso = '';
  if (role === 'employee') {
    // "Minha escala" só aparece se o e-mail do convite for o mesmo do cadastro do funcionário
    const { data: match } = await supabase.from('employees').select('id').eq('organization_id', ctx.orgId).ilike('email', email).limit(1);
    if (!match?.length) aviso = ' Atenção: nenhum funcionário tem esse e-mail no cadastro. Coloque o e-mail na ficha da pessoa em Equipe, senão ela não verá a própria escala.';
  }
  return {
    ok: (sent ? `Convite enviado por e-mail para ${email}. O link também está aqui, se precisar.` : `Convite criado para ${email}. Mande o link abaixo para a pessoa.`) + aviso,
    link,
  };
}

export async function revokeInvite(fd: FormData) {
  const ctx = await getContext();
  if (!ctx.canManageUsers) return;
  const supabase = await createClient();
  await supabase.from('invitations').delete().eq('id', String(fd.get('id'))).eq('organization_id', ctx.orgId);
  revalidatePath('/app/usuarios');
}

export async function changeRole(fd: FormData) {
  const ctx = await getContext();
  if (!ctx.canManageUsers) return;
  const role = String(fd.get('role') ?? '');
  if (!ROLES.includes(role)) return;
  const supabase = await createClient();
  await supabase.from('memberships').update({ role }).eq('id', String(fd.get('id'))).eq('organization_id', ctx.orgId).neq('role', 'owner');
  revalidatePath('/app/usuarios');
}

export async function removeMember(fd: FormData) {
  const ctx = await getContext();
  if (!ctx.canManageUsers) return;
  const supabase = await createClient();
  await supabase.from('memberships').delete().eq('id', String(fd.get('id'))).eq('organization_id', ctx.orgId).neq('role', 'owner');
  revalidatePath('/app/usuarios');
}

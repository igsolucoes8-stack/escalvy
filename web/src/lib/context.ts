/* eslint-disable @typescript-eslint/no-explicit-any */
import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

export type Role = 'owner' | 'admin' | 'manager' | 'hr' | 'employee';

export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Dono',
  admin: 'Administrador',
  manager: 'Gerente',
  hr: 'RH',
  employee: 'Funcionário',
};

export interface OrgOption {
  id: string;
  name: string;
  role: Role;
}

export interface Ctx {
  userId: string;
  email: string;
  fullName: string;
  orgId: string;
  orgName: string;
  activity: string;
  role: Role;
  unitId: string | null;
  orgs: OrgOption[];
  // permissões derivadas do papel (o banco confere de novo pelo RLS)
  canManageUsers: boolean;
  canEditRules: boolean;
  canEditSchedule: boolean;
  canSeeSalary: boolean;
  canEditTeam: boolean;
}

// Contexto do usuário logado: quem é, em quais empresas está e qual é a ativa.
// `cache` faz o layout e a página dividirem o mesmo resultado dentro de uma requisição (antes cada um repetia 3 idas ao banco).
export const getContext = cache(async (): Promise<Ctx> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const [{ data: memberships }, { data: profile }] = await Promise.all([
    supabase
      .from('memberships')
      .select('role, unit_id, organization_id, organizations(id, name, activity)')
      .eq('user_id', user.id)
      .order('created_at', { ascending: true }),
    supabase.from('profiles').select('full_name').eq('id', user.id).maybeSingle(),
  ]);

  if (!memberships || memberships.length === 0) redirect('/onboarding');

  const rows = memberships as any[];
  const wanted = (await cookies()).get('org_id')?.value;
  const active = rows.find((m) => m.organization_id === wanted) ?? rows[0];
  const org = Array.isArray(active.organizations) ? active.organizations[0] : active.organizations;
  const role = active.role as Role;

  return {
    userId: user.id,
    email: user.email ?? '',
    fullName: profile?.full_name ?? user.email ?? '',
    orgId: active.organization_id,
    orgName: org?.name ?? '',
    activity: org?.activity ?? 'comercio',
    role,
    unitId: active.unit_id ?? null,
    orgs: rows.map((m) => {
      const o = Array.isArray(m.organizations) ? m.organizations[0] : m.organizations;
      return { id: m.organization_id, name: o?.name ?? '', role: m.role as Role };
    }),
    canManageUsers: role === 'owner' || role === 'admin',
    canEditRules: role === 'owner' || role === 'admin',
    canEditSchedule: role === 'owner' || role === 'admin' || role === 'manager',
    canSeeSalary: role === 'owner' || role === 'admin' || role === 'hr',
    canEditTeam: role === 'owner' || role === 'admin' || role === 'hr' || role === 'manager',
  };
});

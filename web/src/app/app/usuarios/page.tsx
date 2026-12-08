/* eslint-disable @typescript-eslint/no-explicit-any */
import { redirect } from 'next/navigation';
import { getContext, ROLE_LABEL, type Role } from '@/lib/context';
import { createClient } from '@/lib/supabase/server';
import InviteForm from './InviteForm';
import RoleSelect from './RoleSelect';
import { removeMember, revokeInvite } from './actions';

const initials = (n: string) => n.trim().split(/\s+/).slice(0, 2).map((x) => x.charAt(0).toUpperCase()).join('') || '?';
const hue = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
};

export default async function UsuariosPage() {
  const ctx = await getContext();
  if (!ctx.canManageUsers) redirect('/app');
  const supabase = await createClient();

  const { data: members } = await supabase.from('memberships').select('id, role, user_id, created_at').eq('organization_id', ctx.orgId).order('created_at', { ascending: true });
  const ids = (members ?? []).map((m: any) => m.user_id);
  const { data: profiles } = ids.length ? await supabase.from('profiles').select('id, full_name, email').in('id', ids) : { data: [] };
  const byId = new Map((profiles ?? []).map((p: any) => [p.id, p]));

  const { data: invites } = await supabase
    .from('invitations')
    .select('id, email, role, created_at, expires_at')
    .eq('organization_id', ctx.orgId)
    .is('accepted_at', null)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false });

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1 className="large-title">Usuários</h1>
          <p className="sub">Quem pode entrar no sistema de {ctx.orgName}.</p>
        </div>
      </div>

      <div className="card">
        <h3>Convidar pessoa</h3>
        <p className="lead">Ela recebe um link e entra com o próprio e-mail.</p>
        <InviteForm />
      </div>

      <div className="list-title">Pessoas com acesso</div>
      <div className="list">
        {(members ?? []).map((m: any) => {
          const p: any = byId.get(m.user_id);
          const isOwner = m.role === 'owner';
          const name = p?.full_name ?? p?.email ?? '—';
          return (
            <div className="item" key={m.id}>
              <span className="avatar" style={{ background: `hsl(${hue((p?.email ?? '') + name)} 55% 46%)` }}>
                {initials(name)}
              </span>
              <span className="grow">
                <span className="t" style={{ display: 'block' }}>
                  {name} {m.user_id === ctx.userId && <span className="pill" style={{ marginLeft: 6 }}>você</span>}
                </span>
                <span className="d" style={{ display: 'block' }}>{p?.email ?? ''}</span>
              </span>
              {isOwner ? (
                <span className="pill brand">{ROLE_LABEL.owner}</span>
              ) : (
                <>
                  <RoleSelect id={m.id} role={m.role} />
                  <form action={removeMember}>
                    <input type="hidden" name="id" value={m.id} />
                    <button className="btn danger sm" type="submit">
                      Remover
                    </button>
                  </form>
                </>
              )}
            </div>
          );
        })}
      </div>

      {invites && invites.length > 0 && (
        <>
          <div className="list-title">Convites pendentes</div>
          <div className="list">
            {invites.map((i: any) => (
              <div className="item" key={i.id}>
                <span className="grow">
                  <span className="t" style={{ display: 'block' }}>{i.email}</span>
                  <span className="d" style={{ display: 'block' }}>
                    {ROLE_LABEL[i.role as Role]} · vale até {new Date(i.expires_at).toLocaleDateString('pt-BR')}
                  </span>
                </span>
                <form action={revokeInvite}>
                  <input type="hidden" name="id" value={i.id} />
                  <button className="btn sm" type="submit">
                    Cancelar
                  </button>
                </form>
              </div>
            ))}
          </div>
        </>
      )}
    </main>
  );
}

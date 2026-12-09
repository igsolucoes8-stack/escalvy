/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getContext } from '@/lib/context';
import { createClient } from '@/lib/supabase/server';
import { DOW_SHORT } from '@/lib/mapping';

const initials = (n: string) => n.trim().split(/\s+/).slice(0, 2).map((x) => x.charAt(0).toUpperCase()).join('');
const hue = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
};

export default async function EquipePage({ searchParams }: { searchParams: Promise<{ importados?: string; ignorados?: string; semsalario?: string }> }) {
  const sp = await searchParams;
  const imported = Number(sp.importados);
  const ignored = Number(sp.ignorados);
  const ctx = await getContext();
  if (ctx.role === 'employee') redirect('/app');
  const supabase = await createClient();

  const [empsR, shiftsR] = await Promise.all([
    supabase.from('employees').select('*').eq('organization_id', ctx.orgId).order('active', { ascending: false }).order('name'),
    supabase.from('shift_templates').select('id, name').eq('organization_id', ctx.orgId),
  ]);
  const shiftName = new Map((shiftsR.data ?? []).map((s: any) => [s.id, s.name]));
  const emps = (empsR.data ?? []) as any[];
  const active = emps.filter((e) => e.active).length;

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1 className="large-title">Equipe</h1>
          <p className="sub">{active === 0 ? 'Ninguém ainda' : `${active} pessoa${active > 1 ? 's' : ''} na escala`}</p>
        </div>
        {ctx.canEditTeam && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Link className="btn tint" href="/app/equipe/importar">
              Importar planilha
            </Link>
            <Link className="btn primary" href="/app/equipe/novo">
              + Adicionar
            </Link>
          </div>
        )}
      </div>

      {Number.isInteger(imported) && imported > 0 && (
        <div className="msg ok" role="status" style={{ marginBottom: 16 }}>
          {imported} {imported === 1 ? 'pessoa importada' : 'pessoas importadas'}
          {ignored > 0 ? ` · ${ignored} ignorada${ignored > 1 ? 's' : ''} (já cadastrada ou inválida)` : ''}.
          {sp.semsalario ? ' Os salários não foram salvos; informe-os na ficha de cada pessoa.' : ''}
        </div>
      )}

      {emps.length === 0 ? (
        <div className="card empty">
          <p style={{ fontSize: 17, fontWeight: 600, color: 'var(--ink)', marginBottom: 6 }}>Comece pela sua equipe</p>
          <p style={{ marginBottom: 18 }}>Envie sua planilha do Excel ou cole os nomes de uma vez.</p>
          {ctx.canEditTeam && (
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              <Link className="btn primary" href="/app/equipe/importar">
                Importar planilha
              </Link>
              <Link className="btn tint" href="/app/equipe/novo">
                Adicionar pessoas
              </Link>
            </div>
          )}
        </div>
      ) : (
        <div className="list">
          {emps.map((e) => {
            const fx = (e.fixed_days_off ?? []) as number[];
            const bits = [e.job_title, e.preferred_shift_id ? shiftName.get(e.preferred_shift_id) : null, fx.length ? `folga ${fx.map((d) => DOW_SHORT[d]).join(', ')}` : null].filter(Boolean);
            const inner = (
              <>
                <span className="avatar" style={{ background: `hsl(${hue(e.id + e.name)} 55% 46%)`, opacity: e.active ? 1 : 0.5 }}>
                  {initials(e.name)}
                </span>
                <span className="grow">
                  <span className="t" style={{ display: 'block' }}>
                    {e.name} {!e.active && <span className="pill" style={{ marginLeft: 6 }}>inativo</span>}
                  </span>
                  <span className="d" style={{ display: 'block' }}>{bits.join(' · ') || 'Sem preferências'}</span>
                </span>
                {ctx.canEditTeam && (
                  <svg className="chev" width="8" height="14" viewBox="0 0 8 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M1 1l6 6-6 6" />
                  </svg>
                )}
              </>
            );
            return ctx.canEditTeam ? (
              <Link key={e.id} className="item" href={`/app/equipe/${e.id}`}>
                {inner}
              </Link>
            ) : (
              <div key={e.id} className="item">
                {inner}
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}

/* eslint-disable @typescript-eslint/no-explicit-any */
import { getContext } from '@/lib/context';
import { createClient } from '@/lib/supabase/server';
import Engine from '@/engine/engine';

function todayBR(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
}

// Portal do funcionário: só a própria escala publicada (o RLS do banco garante isso).
export default async function MinhaEscalaPage() {
  const ctx = await getContext();
  const supabase = await createClient();
  const today = todayBR();

  const { data: emp } = await supabase.from('employees').select('id, name').eq('organization_id', ctx.orgId).eq('user_id', ctx.userId).maybeSingle();
  if (!emp) {
    return (
      <main className="page">
        <div className="page-head">
          <h1 className="large-title">Minha escala</h1>
        </div>
        <div className="card empty">Seu login ainda não está ligado a um cadastro de funcionário. Peça ao responsável para vincular o seu e-mail.</div>
      </main>
    );
  }

  const [asgR, shiftsR] = await Promise.all([
    supabase.from('assignments').select('work_date, shift_id').eq('employee_id', emp.id).gte('work_date', today).order('work_date').limit(70),
    supabase.from('shift_templates').select('id, name, start_time, end_time').eq('organization_id', ctx.orgId),
  ]);
  const shiftById = new Map((shiftsR.data ?? []).map((s: any) => [s.id, s]));
  const days = (asgR.data ?? []) as any[];

  // Agrupa por semana (segunda a domingo)
  const weeks = new Map<string, any[]>();
  for (const a of days) {
    const dow = Engine.dowOf(a.work_date);
    const monday = Engine.addDays(a.work_date, -((dow + 6) % 7));
    weeks.set(monday, [...(weeks.get(monday) ?? []), a]);
  }

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1 className="large-title">Minha escala</h1>
          <p className="sub">Olá, {emp.name.split(' ')[0]}. Estes são os seus próximos dias.</p>
        </div>
      </div>

      {days.length === 0 ? (
        <div className="card empty">Nenhuma escala publicada para os próximos dias.</div>
      ) : (
        [...weeks.entries()].map(([monday, list]) => (
          <div key={monday}>
            <div className="list-title">
              Semana de {Engine.fmtDM(monday)} a {Engine.fmtDM(Engine.addDays(monday, 6))}
            </div>
            <div className="list">
              {list.map((a) => {
                const s: any = a.shift_id ? shiftById.get(a.shift_id) : null;
                const dow = Engine.dowOf(a.work_date);
                const isToday = a.work_date === today;
                return (
                  <div className="item" key={a.work_date} style={isToday ? { background: 'var(--brand-soft)' } : undefined}>
                    <span style={{ width: 48, textAlign: 'center', flex: 'none' }}>
                      <span style={{ display: 'block', fontSize: 12, fontWeight: 600, color: dow === 0 ? 'var(--err)' : 'var(--faint)', textTransform: 'uppercase' }}>{Engine.DOW_SHORT[dow]}</span>
                      <span style={{ display: 'block', fontSize: 24, fontWeight: 700, letterSpacing: '-0.03em', lineHeight: 1.1 }}>{a.work_date.slice(8)}</span>
                    </span>
                    <span className="grow">
                      {s ? (
                        <>
                          <span className="t" style={{ display: 'block' }}>{s.name}</span>
                          <span className="d" style={{ display: 'block' }}>
                            {String(s.start_time).slice(0, 5)} às {String(s.end_time).slice(0, 5)}
                          </span>
                        </>
                      ) : (
                        <span className="t" style={{ color: 'var(--mut)' }}>Folga</span>
                      )}
                    </span>
                    {isToday && <span className="pill brand">Hoje</span>}
                  </div>
                );
              })}
            </div>
          </div>
        ))
      )}
    </main>
  );
}

/* eslint-disable @typescript-eslint/no-explicit-any */
// Banco de mentira para testar as ferramentas da IA sem tocar no Supabase. Tem DUAS empresas, para provar
// que uma nunca enxerga a outra mesmo que o RLS falhasse. Registra toda consulta feita.
export const ORG_A = 'aaaaaaaa-0000-4000-8000-000000000001';
export const ORG_B = 'bbbbbbbb-0000-4000-8000-000000000002';

const emp = (org: string, n: number, name: string, extra: Record<string, any> = {}) => ({
  id: `${org.slice(0, 8)}-1111-4111-8111-${String(n).padStart(12, '0')}`,
  organization_id: org, unit_id: org + '-u', user_id: null, name, job_title: 'Vendedor', sex: 'M', birth_date: '1990-05-10',
  email: `p${n}@exemplo.com`, phone: '11999990000', contract_weekly_hours: null, preferred_shift_id: null, fixed_days_off: [],
  is_apprentice: false, apprentice_primary_edu: false, sunday_rotation_biweekly: false, active: true, created_at: '2026-10-01T12:00:00Z', ...extra,
});

export function fakeData() {
  const shifts = [
    { id: 'aaaaaaaa-2222-4222-8222-000000000001', organization_id: ORG_A, name: 'Manhã', start_time: '08:00:00', end_time: '17:00:00', break_minutes: 60, min_people: 2, sort_order: 0 },
    { id: 'aaaaaaaa-2222-4222-8222-000000000002', organization_id: ORG_A, name: 'Tarde', start_time: '13:00:00', end_time: '22:00:00', break_minutes: 60, min_people: 2, sort_order: 1 },
    { id: 'bbbbbbbb-2222-4222-8222-000000000001', organization_id: ORG_B, name: 'Turno Secreto B', start_time: '06:00:00', end_time: '15:00:00', break_minutes: 60, min_people: 1, sort_order: 0 },
  ];
  const employees = [
    emp(ORG_A, 1, 'Ana Souza', { sex: 'F', job_title: 'Caixa' }),
    emp(ORG_A, 2, 'Bruno Lima'),
    emp(ORG_A, 3, 'Carla Dias', { sex: 'F' }),
    emp(ORG_A, 4, 'Diego Alves'),
    emp(ORG_A, 5, 'Elisa Rocha', { sex: 'F' }),
    emp(ORG_A, 6, 'Hugo Prado'),
    emp(ORG_B, 7, 'Zelia Segredo'),
  ];
  // duas escalas publicadas/rascunho: a anterior (16/11) e a atual (14/12)
  const schedules = [
    { id: 's-old', organization_id: ORG_A, unit_id: ORG_A + '-u', start_date: '2026-11-16', weeks: 4, status: 'published', version: 1, published_at: '2026-11-10T12:00:00Z' },
    { id: 's-new', organization_id: ORG_A, unit_id: ORG_A + '-u', start_date: '2026-12-14', weeks: 4, status: 'draft', version: 1, published_at: null },
  ];
  const assignments: any[] = [];
  const day = (iso: string, n: number) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  employees.filter((e) => e.organization_id === ORG_A).forEach((e, k) => {
    for (const s of schedules) {
      for (let d = 0; d < 28; d++) {
        // 5x2 simples; Bruno faz um dia a mais na 2ª semana da escala antiga (gera hora extra)
        const extra = s.id === 's-old' && k === 1 && d === 12;
        const off = !extra && ((d + k) % 7 === 5 || (d + k) % 7 === 6);
        assignments.push({ organization_id: ORG_A, schedule_id: s.id, employee_id: e.id, work_date: day(s.start_date, d), shift_id: off ? null : shifts[k % 2].id });
      }
    }
  });
  return {
    organizations: [
      { id: ORG_A, organization_id: ORG_A, name: 'Loja Exemplo', activity: 'comercio', cnpj: null },
      { id: ORG_B, organization_id: ORG_B, name: 'Concorrente Secreta', activity: 'comercio', cnpj: '00.000.000/0001-00' },
    ],
    units: [{ id: ORG_A + '-u', organization_id: ORG_A, name: 'Matriz', city: 'São Paulo', state: 'SP' }, { id: ORG_B + '-u', organization_id: ORG_B, name: 'Unidade Secreta', city: 'Recife', state: 'PE' }],
    employees,
    employee_compensation: employees.map((e, i) => ({ employee_id: e.id, organization_id: e.organization_id, monthly_salary: e.organization_id === ORG_B ? 99999 : 1800 + i * 100, bank_balance_h: 0 })),
    shift_templates: shifts,
    rule_sets: [] as any[],
    holidays: [{ organization_id: null, holiday_date: '2026-12-25', name: 'Natal', scope: 'nacional' }, { organization_id: ORG_B, holiday_date: '2026-12-30', name: 'Feriado da Concorrente', scope: 'empresa' }],
    schedules,
    assignments,
    employee_absences: [{ organization_id: ORG_A, employee_id: employees[2].id, day: '2026-12-21', reason: 'atestado' }, { organization_id: ORG_B, employee_id: employees[6].id, day: '2026-12-21', reason: 'motivo secreto' }],
    memberships: [{ organization_id: ORG_A, user_id: 'user-a', role: 'owner' }, { organization_id: ORG_B, user_id: 'user-b', role: 'owner' }],
    profiles: [{ id: 'user-a', full_name: 'Dona A', email: 'dona@a.com' }, { id: 'user-b', full_name: 'Dono Secreto B', email: 'dono@b.com' }],
    invitations: [{ organization_id: ORG_A, email: 'novo@a.com', role: 'manager', token: 'TOKEN-SECRETO', expires_at: '2099-01-05T12:00:00Z', accepted_at: null }, { organization_id: ORG_A, email: 'velho@a.com', role: 'employee', token: 'TOKEN-VELHO', expires_at: '2020-01-05T12:00:00Z', accepted_at: null }],
    audit_log: [{ organization_id: ORG_A, actor_id: 'user-a', action: 'UPDATE', table_name: 'employees', created_at: '2026-12-20T12:00:00Z', new_data: { salario: 5000 } }],
  } as Record<string, any[]>;
}

export function fakeSupabase(data: Record<string, any[]>) {
  const log: { table: string; columns: string; filters: string[]; op: string }[] = [];
  let seq = 0;
  const from = (table: string) => {
    const entry = { table, columns: '', filters: [] as string[], op: 'select' };
    log.push(entry);
    const store = () => (data[table] = data[table] ?? []);
    const tests: ((r: any) => boolean)[] = [];
    let payload: any = null;
    let conflict: string[] = [];
    let limit = Infinity;
    let window: [number, number] | null = null;
    let single = false;
    const where = (label: string, fn: (r: any) => boolean) => (label && entry.filters.push(label), tests.push(fn), q);
    const run = () => {
      const match = () => store().filter((r) => tests.every((t) => t(r)));
      let out: any[];
      if (entry.op === 'insert') {
        out = (Array.isArray(payload) ? payload : [payload]).map((v) => {
          const r = structuredClone(v);
          if (table === 'rule_sets' && r.is_active === undefined) r.is_active = true; // padrão da coluna no banco
          if (table === 'ai_changes') Object.assign(r, { id: `cccccccc-0000-4000-8000-${String(++seq).padStart(12, '0')}`, status: 'proposed', cells: [], created_at: new Date().toISOString(), ...r });
          store().push(r);
          return r;
        });
      } else if (entry.op === 'upsert') {
        out = (Array.isArray(payload) ? payload : [payload]).map((v) => {
          const old = store().find((r) => conflict.every((k) => r[k] === v[k]));
          if (old) return Object.assign(old, structuredClone(v));
          const r = structuredClone(v);
          store().push(r);
          return r;
        });
      } else if (entry.op === 'update') {
        out = match();
        out.forEach((r) => Object.assign(r, structuredClone(payload)));
      } else if (entry.op === 'delete') {
        out = match();
        data[table] = store().filter((r) => !out.includes(r));
      } else {
        out = match();
        out = out.slice(0, limit);
        if (window) out = out.slice(window[0], window[1] + 1);
      }
      // como o Supabase: só devolve as colunas pedidas
      const cols = entry.columns && entry.columns !== '*' ? entry.columns.split(',').map((c) => c.trim()) : null;
      const view = out.map((r) => (cols ? Object.fromEntries(cols.map((c) => [c, structuredClone(r[c])])) : structuredClone(r)));
      return { data: single ? (view[0] ?? null) : view, error: null };
    };
    const q: any = {
      select: (c?: string) => ((entry.columns = c ?? '*'), q),
      insert: (v: any) => ((entry.op = 'insert'), (payload = v), q),
      update: (v: any) => ((entry.op = 'update'), (payload = v), q),
      upsert: (v: any, o?: { onConflict?: string }) => ((entry.op = 'upsert'), (payload = v), (conflict = (o?.onConflict ?? 'id').split(',')), q),
      delete: () => ((entry.op = 'delete'), q),
      eq: (k: string, v: any) => where(`eq:${k}=${v}`, (r) => r[k] === v),
      is: (k: string, v: any) => where(`is:${k}`, (r) => (r[k] ?? null) === v),
      in: (k: string, v: any[]) => where(`in:${k}=${v.join(',')}`, (r) => v.includes(r[k])),
      gte: (k: string, v: any) => where('', (r) => r[k] >= v),
      lte: (k: string, v: any) => where('', (r) => r[k] <= v),
      or: (expr: string) => {
        const org = /organization_id\.eq\.([^,]+)/.exec(expr)?.[1];
        return where(`or:${expr}`, (r) => r.organization_id === null || r.organization_id === org);
      },
      order: () => q,
      limit: (n: number) => ((limit = n), q),
      range: (a: number, b: number) => ((window = [a, b]), q),
      single: () => ((single = true), q),
      maybeSingle: () => ((single = true), q),
      then: (ok: any, fail: any) => Promise.resolve().then(run).then(ok, fail),
    };
    return q;
  };
  return { client: { from }, log };
}

export function fakeCtx(role: 'owner' | 'admin' | 'manager' | 'hr', org = ORG_A): any {
  return {
    userId: 'user-a', email: 'dona@a.com', fullName: 'Dona A', orgId: org, orgName: 'Loja Exemplo', activity: 'comercio', role, unitId: null, orgs: [],
    canManageUsers: role === 'owner' || role === 'admin', canEditRules: role === 'owner' || role === 'admin',
    canEditSchedule: role !== 'hr', canSeeSalary: role !== 'manager', canEditTeam: true,
  };
}

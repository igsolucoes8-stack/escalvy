/* eslint-disable @typescript-eslint/no-explicit-any */
import Engine from '@/engine/engine';
import type { Ctx } from '@/lib/context';
import { createClient } from '@/lib/supabase/server';
import { rulesFromParams, toEngineEmployee, toEngineShift } from '@/lib/mapping';

export type Grid = Record<string, Record<string, string>>;

export interface BoardData {
  unitId: string | null;
  weeks: number;
  shifts: any[];
  employees: any[];
  rules: Record<string, any>;
  ruleSetId: string | null;
  grid: Grid;
  schedule: { id: string; status: string; version: number } | null;
}

// Lê, de uma vez, tudo que o quadro de escala precisa para o período que começa em "start".
// Usa a sessão do usuário: o RLS do banco decide o que cada papel enxerga.
export async function loadBoard(ctx: Ctx, start: string): Promise<BoardData> {
  const supabase = await createClient();

  const [shiftsR, empsR, ruleR, unitsR] = await Promise.all([
    supabase.from('shift_templates').select('*').eq('organization_id', ctx.orgId).order('sort_order').order('name'),
    supabase.from('employees').select('*').eq('organization_id', ctx.orgId).eq('active', true).order('name'),
    supabase.from('rule_sets').select('id, params').eq('organization_id', ctx.orgId).eq('is_active', true).order('version', { ascending: false }).limit(1),
    supabase.from('units').select('id').eq('organization_id', ctx.orgId).order('created_at').limit(1),
  ]);

  const unitId: string | null = ctx.unitId ?? unitsR.data?.[0]?.id ?? null;

  let comps: any[] = [];
  if (ctx.canSeeSalary) {
    const { data } = await supabase.from('employee_compensation').select('employee_id, monthly_salary, bank_balance_h').eq('organization_id', ctx.orgId);
    comps = data ?? [];
  }
  const compById = new Map(comps.map((c) => [c.employee_id, c]));

  const employees = (empsR.data ?? [])
    .filter((e: any) => !unitId || !e.unit_id || e.unit_id === unitId)
    .map((e: any) => toEngineEmployee(e, compById.get(e.id)));

  let schedule: BoardData['schedule'] = null;
  let weeks = 4;
  if (unitId) {
    const { data: sch } = await supabase
      .from('schedules')
      .select('id, status, version, weeks')
      .eq('organization_id', ctx.orgId)
      .eq('unit_id', unitId)
      .eq('start_date', start)
      .maybeSingle();
    if (sch) {
      schedule = { id: sch.id, status: sch.status, version: sch.version };
      weeks = sch.weeks;
    }
  }

  // Alocações do período e dos 7 dias anteriores (o "passado" que o motor usa na virada de período).
  const from = Engine.addDays(start, -7);
  const to = Engine.addDays(start, weeks * 7 - 1);
  const grid: Grid = {};
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data } = await supabase
      .from('assignments')
      .select('employee_id, work_date, shift_id')
      .eq('organization_id', ctx.orgId)
      .gte('work_date', from)
      .lte('work_date', to)
      .order('work_date')
      .order('employee_id')
      .range(offset, offset + pageSize - 1);
    for (const a of data ?? []) {
      (grid[a.employee_id] = grid[a.employee_id] || {})[a.work_date] = a.shift_id ?? 'F';
    }
    if (!data || data.length < pageSize) break;
  }

  return {
    unitId,
    weeks,
    shifts: (shiftsR.data ?? []).map(toEngineShift),
    employees,
    rules: rulesFromParams(ruleR.data?.[0]?.params, ctx.activity),
    ruleSetId: ruleR.data?.[0]?.id ?? null,
    grid,
    schedule,
  };
}

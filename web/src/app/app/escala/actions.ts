'use server';

import { revalidatePath } from 'next/cache';
import Engine from '@/engine/engine';
import { getContext, type Ctx } from '@/lib/context';
import { createClient } from '@/lib/supabase/server';
import { loadBoard } from '@/lib/schedule-data';
import { ISO_RE, UUID_RE } from '@/lib/mapping';
import NL from '@/engine/nl';
import { interpret } from '@/lib/ai';

export interface AssignmentRow {
  employee_id: string;
  work_date: string;
  shift_id: string | null;
}

export type ActionResult =
  | { ok: true; status?: string; savedAt?: string; message?: string }
  | { ok: false; error: string };

type Supa = Awaited<ReturnType<typeof createClient>>;

function validStart(start: string): boolean {
  return ISO_RE.test(start) && Engine.dowOf(start) === 1;
}

async function unitFor(supabase: Supa, ctx: Ctx): Promise<string | null> {
  if (ctx.unitId) return ctx.unitId;
  const { data } = await supabase.from('units').select('id').eq('organization_id', ctx.orgId).order('created_at').limit(1).maybeSingle();
  return data?.id ?? null;
}

async function findSchedule(supabase: Supa, ctx: Ctx, unitId: string, start: string) {
  const { data } = await supabase
    .from('schedules')
    .select('id, status, version, weeks')
    .eq('organization_id', ctx.orgId)
    .eq('unit_id', unitId)
    .eq('start_date', start)
    .maybeSingle();
  return data;
}

// Grava o rascunho do período inteiro numa transação (RPC replace_assignments).
export async function saveSchedule(start: string, weeks: number, rows: AssignmentRow[]): Promise<ActionResult> {
  const ctx = await getContext();
  if (!ctx.canEditSchedule) return { ok: false, error: 'Você não tem permissão para editar a escala.' };
  if (!validStart(start) || !Number.isInteger(weeks) || weeks < 1 || weeks > 6) return { ok: false, error: 'Período inválido.' };
  if (!Array.isArray(rows) || rows.length > 6000) return { ok: false, error: 'Escala grande demais.' };

  const last = Engine.addDays(start, weeks * 7 - 1);
  for (const r of rows) {
    if (!UUID_RE.test(r.employee_id) || !ISO_RE.test(r.work_date) || r.work_date < start || r.work_date > last || (r.shift_id !== null && !UUID_RE.test(r.shift_id))) {
      return { ok: false, error: 'Há uma alocação inválida na escala.' };
    }
  }

  const supabase = await createClient();
  const unitId = await unitFor(supabase, ctx);
  if (!unitId) return { ok: false, error: 'A empresa não tem unidade cadastrada.' };

  let sch = await findSchedule(supabase, ctx, unitId, start);
  if (sch && sch.status === 'published') return { ok: false, error: 'Esta escala está publicada. Reabra para editar.' };
  if (!sch) {
    const { data, error } = await supabase
      .from('schedules')
      .insert({ organization_id: ctx.orgId, unit_id: unitId, start_date: start, weeks, created_by: ctx.userId })
      .select('id, status, version, weeks')
      .single();
    if (error || !data) return { ok: false, error: 'Não foi possível criar a escala.' };
    sch = data;
  }

  const { error } = await supabase.rpc('replace_assignments', { p_schedule_id: sch.id, p_rows: rows });
  if (error) return { ok: false, error: 'Não foi possível salvar a escala. Tente novamente.' };
  return { ok: true, status: sch.status, savedAt: new Date().toISOString() };
}

// Confere a escala NO SERVIDOR (não confia no navegador) e então publica, ou envia para aprovação.
export async function submitSchedule(start: string): Promise<ActionResult> {
  const ctx = await getContext();
  if (!ctx.canEditSchedule) return { ok: false, error: 'Você não tem permissão.' };
  if (!validStart(start)) return { ok: false, error: 'Período inválido.' };

  const data = await loadBoard(ctx, start);
  if (!data.schedule || !data.unitId) return { ok: false, error: 'Salve a escala antes de publicar.' };
  if (data.schedule.status === 'published') return { ok: false, error: 'Esta escala já está publicada.' };

  const ectx = Engine.makeCtx({ rules: data.rules, shifts: data.shifts, employees: data.employees, start, weeks: data.weeks });
  const rows = Engine.buildRows(ectx, data.grid);
  const ev = Engine.evaluate(ectx, rows);
  if (ev.errors > 0) {
    return { ok: false, error: `Há ${ev.errors} ponto(s) fora da regra. Corrija antes de publicar.` };
  }

  const supabase = await createClient();
  const violations = ev.violations.slice(0, 100).map((v) => ({ type: v.type, sev: v.sev, empId: v.empId, dates: v.dates, msg: v.msg, src: v.src }));
  await supabase.from('compliance_snapshots').insert({
    organization_id: ctx.orgId,
    schedule_id: data.schedule.id,
    status: ev.status,
    violations,
    created_by: ctx.userId,
  });

  const canPublish = ctx.role === 'owner' || ctx.role === 'admin';
  if (canPublish) {
    const { error } = await supabase
      .from('schedules')
      .update({ status: 'published', published_by: ctx.userId, published_at: new Date().toISOString() })
      .eq('id', data.schedule.id);
    if (error) return { ok: false, error: 'Não foi possível publicar.' };
    revalidatePath('/app', 'layout');
    return {
      ok: true,
      status: 'published',
      message: ev.status === 'pendente' ? 'Escala publicada. Atenção: o status é pendente de confirmação normativa (confirme sua convenção coletiva em Regras).' : 'Escala publicada.',
    };
  }
  const { error } = await supabase.from('schedules').update({ status: 'pending_approval' }).eq('id', data.schedule.id);
  if (error) return { ok: false, error: 'Não foi possível enviar para aprovação.' };
  return { ok: true, status: 'pending_approval', message: 'Escala enviada para aprovação do dono ou administrador.' };
}

export async function reopenSchedule(start: string): Promise<ActionResult> {
  const ctx = await getContext();
  if (ctx.role !== 'owner' && ctx.role !== 'admin') return { ok: false, error: 'Só dono ou administrador reabre uma escala.' };
  if (!validStart(start)) return { ok: false, error: 'Período inválido.' };

  const supabase = await createClient();
  const unitId = await unitFor(supabase, ctx);
  if (!unitId) return { ok: false, error: 'Unidade não encontrada.' };
  const sch = await findSchedule(supabase, ctx, unitId, start);
  if (!sch) return { ok: false, error: 'Escala não encontrada.' };

  const { error } = await supabase.from('schedules').update({ status: 'draft', version: sch.version + 1 }).eq('id', sch.id);
  if (error) return { ok: false, error: 'Não foi possível reabrir.' };
  revalidatePath('/app', 'layout');
  return { ok: true, status: 'draft', message: 'Escala reaberta como rascunho.' };
}

export type RequestResult =
  | { ok: true; said: string[]; unknown: string[]; updates: { id: string; folgaFixa: number[]; turno: string }[]; via: 'claude' | 'local' }
  | { ok: false; error: string };

// "Ana folga sábado", "Diego só de tarde": entende o pedido, grava as preferências no cadastro
// e devolve o que mudou. O quadro, no navegador, reajusta a escala com as novas preferências.
export async function applyRequest(text: string): Promise<RequestResult> {
  const ctx = await getContext();
  if (!ctx.canEditSchedule || !ctx.canEditTeam) return { ok: false, error: 'Você não tem permissão para isso.' };
  const t = String(text ?? '').trim();
  if (t.length < 3) return { ok: false, error: 'Escreva o pedido, por exemplo: “Ana folga sábado”.' };
  if (t.length > 500) return { ok: false, error: 'Pedido muito longo. Use até 500 caracteres.' };

  const supabase = await createClient();
  const [empsR, shiftsR] = await Promise.all([
    supabase.from('employees').select('id, name, fixed_days_off, preferred_shift_id').eq('organization_id', ctx.orgId).eq('active', true),
    supabase.from('shift_templates').select('id, name').eq('organization_id', ctx.orgId),
  ]);
  const emps = (empsR.data ?? []) as { id: string; name: string; fixed_days_off: number[] | null; preferred_shift_id: string | null }[];
  const shifts = (shiftsR.data ?? []) as { id: string; name: string }[];
  if (emps.length === 0) return { ok: false, error: 'Cadastre a equipe primeiro.' };

  const it = await interpret(t, emps.map((e) => ({ id: e.id, name: e.name })), shifts);
  if (it.acts.length === 0) {
    return { ok: false, error: 'Não entendi esse pedido. Tente algo como “Ana folga sábado”, “Diego só de tarde” ou “Carla não trabalha domingo”.' };
  }

  const byEmp = new Map<string, typeof it.acts>();
  for (const a of it.acts) byEmp.set(a.id, [...(byEmp.get(a.id) ?? []), a]);

  const updates: { id: string; folgaFixa: number[]; turno: string }[] = [];
  for (const [id, acts] of byEmp) {
    const e = emps.find((x) => x.id === id)!;
    const next = NL.applyToEmployee({ folgaFixa: e.fixed_days_off ?? [], turno: e.preferred_shift_id ?? '' }, acts);
    const { error } = await supabase
      .from('employees')
      .update({ fixed_days_off: next.folgaFixa, preferred_shift_id: next.turno || null })
      .eq('id', id)
      .eq('organization_id', ctx.orgId);
    if (error) return { ok: false, error: 'Não foi possível salvar a preferência. Tente de novo.' };
    updates.push({ id, ...next });
  }

  const said = it.acts.map((a) => NL.describe(a, emps.find((x) => x.id === a.id)!.name, shifts));
  revalidatePath('/app/equipe');
  return { ok: true, said, unknown: it.unknown, updates, via: it.via };
}

'use server';

import { revalidatePath } from 'next/cache';
import Engine from '@/engine/engine';
import { getContext, type Ctx } from '@/lib/context';
import { createClient } from '@/lib/supabase/server';
import { loadBoard } from '@/lib/schedule-data';
import { ISO_RE, UUID_RE } from '@/lib/mapping';
import NL from '@/engine/nl';
import { assist } from '@/lib/ai';
import { makeToolRunner, toolsFor } from '@/lib/ai-data';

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

export interface AskSnapshot {
  start: string;
  weeks: number;
  editable: boolean; // a escala aberta pode ser alterada agora (rascunho)
  contexto: string; // escala atual em texto, montada no navegador (só leitura para o assistente)
}

export type AskResult =
  | {
      ok: true;
      via: 'claude' | 'local';
      answer: string;
      said: string[];
      unknown: string[];
      notes: string[];
      updates: { id: string; folgaFixa: number[]; turno: string }[];
      absences: { id: string; dates: string[] }[]; // lista completa de ausências das pessoas afetadas
      edits: { id: string; date: string; code: string }[];
      consulted: string[];
    }
  | { ok: false; error: string };

// Assistente: responde perguntas sobre a escala e entende pedidos de alteração.
// Grava preferências (cadastro) e ausências por data (banco). Os ajustes pontuais voltam para o navegador,
// que reajusta a escala com o motor de regras: nada que quebre a lei é aplicado.
export async function askAssistant(text: string, snap: AskSnapshot): Promise<AskResult> {
  const ctx = await getContext();
  if (!ctx.canEditTeam) return { ok: false, error: 'O assistente é para quem administra a equipe.' };
  const t = String(text ?? '').trim();
  if (t.length < 3) return { ok: false, error: 'Escreva o pedido ou a pergunta, por exemplo: “Ana folga sábado” ou “quem trabalha no domingo?”.' };
  if (t.length > 600) return { ok: false, error: 'Texto muito longo. Use até 600 caracteres.' };
  if (!snap || !ISO_RE.test(snap.start) || !Number.isInteger(snap.weeks) || snap.weeks < 1 || snap.weeks > 8 || typeof snap.contexto !== 'string' || snap.contexto.length > 70_000) {
    return { ok: false, error: 'Não foi possível ler a escala aberta. Recarregue a página.' };
  }
  const canEdit = ctx.canEditSchedule && ctx.canEditTeam && !!snap.editable;

  const supabase = await createClient();
  const lo = Engine.addDays(snap.start, -400);
  const hi = Engine.addDays(snap.start, snap.weeks * 7 + 400);
  const [empsR, shiftsR, absR] = await Promise.all([
    supabase.from('employees').select('id, name, fixed_days_off, preferred_shift_id').eq('organization_id', ctx.orgId).eq('active', true),
    supabase.from('shift_templates').select('id, name, start_time, end_time').eq('organization_id', ctx.orgId),
    supabase.from('employee_absences').select('employee_id, day').eq('organization_id', ctx.orgId).gte('day', lo).lte('day', hi).order('day'),
  ]);
  const emps = (empsR.data ?? []) as { id: string; name: string; fixed_days_off: number[] | null; preferred_shift_id: string | null }[];
  const shifts = (shiftsR.data ?? []) as { id: string; name: string; start_time: string; end_time: string }[];
  if (emps.length === 0) return { ok: false, error: 'Cadastre a equipe primeiro.' };

  const absBy = new Map<string, string[]>();
  for (const a of (absR.data ?? []) as { employee_id: string; day: string }[]) absBy.set(a.employee_id, [...(absBy.get(a.employee_id) ?? []), a.day]);

  const r = await assist({
    text: t,
    today: new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }),
    periodStart: snap.start,
    weeks: snap.weeks,
    canEdit,
    emps: emps.map((e) => ({ id: e.id, name: e.name, folgaFixa: e.fixed_days_off ?? [], turno: e.preferred_shift_id ?? '' })),
    shifts: shifts.map((s) => ({ id: s.id, name: s.name, time: `${String(s.start_time).slice(0, 5)} às ${String(s.end_time).slice(0, 5)}` })),
    absences: [...absBy.entries()].map(([id, dates]) => ({ id, dates })),
    contexto: snap.contexto,
  }, { defs: toolsFor(ctx), run: makeToolRunner(ctx, supabase) });

  const nameOf = (id: string) => emps.find((x) => x.id === id)?.name ?? '';
  const shiftName = (id: string) => (id === 'F' ? 'folga' : shifts.find((s) => s.id === id)?.name ?? '');
  const notes: string[] = [];
  const said: string[] = [];
  const updates: { id: string; folgaFixa: number[]; turno: string }[] = [];
  const absences: { id: string; dates: string[] }[] = [];
  let edits: { id: string; date: string; code: string }[] = [];

  const wantsChange = r.prefs.length + r.absences.length + r.edits.length > 0;
  if (wantsChange && !canEdit) {
    notes.push('Esta escala não pode ser alterada agora (publicada ou sem permissão). Reabra como rascunho para pedir mudanças.');
  } else if (wantsChange) {
    // 1) preferências fixas
    const byEmp = new Map<string, typeof r.prefs>();
    for (const a of r.prefs) byEmp.set(a.id, [...(byEmp.get(a.id) ?? []), a]);
    for (const [id, acts] of byEmp) {
      const e = emps.find((x) => x.id === id)!;
      const next = NL.applyToEmployee({ folgaFixa: e.fixed_days_off ?? [], turno: e.preferred_shift_id ?? '' }, acts);
      const { error } = await supabase.from('employees').update({ fixed_days_off: next.folgaFixa, preferred_shift_id: next.turno || null }).eq('id', id).eq('organization_id', ctx.orgId);
      if (error) return { ok: false, error: 'Não foi possível salvar a preferência. Tente de novo.' };
      updates.push({ id, ...next });
    }
    for (const a of r.prefs) said.push(NL.describe(a, nameOf(a.id), shifts));

    // 2) ausências por data
    const touched = new Set<string>();
    for (const a of r.absences) {
      if (a.op === 'add') {
        const { error } = await supabase.from('employee_absences').upsert(
          a.dates.map((day) => ({ organization_id: ctx.orgId, employee_id: a.id, day, reason: a.reason, created_by: ctx.userId })),
          { onConflict: 'employee_id,day' },
        );
        if (error) return { ok: false, error: 'Não foi possível salvar a ausência. Tente de novo.' };
        said.push(`${nameOf(a.id)} não trabalha em ${a.dates.map((d) => Engine.fmtDM(d)).join(', ')}${a.reason ? ` (${a.reason})` : ''}`);
      } else {
        const { error } = await supabase.from('employee_absences').delete().eq('organization_id', ctx.orgId).eq('employee_id', a.id).in('day', a.dates);
        if (error) return { ok: false, error: 'Não foi possível remover a ausência. Tente de novo.' };
        said.push(`${nameOf(a.id)} volta a poder trabalhar em ${a.dates.map((d) => Engine.fmtDM(d)).join(', ')}`);
      }
      touched.add(a.id);
    }
    if (touched.size) {
      const { data } = await supabase.from('employee_absences').select('employee_id, day').eq('organization_id', ctx.orgId).in('employee_id', [...touched]).gte('day', lo).lte('day', hi).order('day');
      const m = new Map<string, string[]>([...touched].map((id) => [id, []]));
      for (const x of (data ?? []) as { employee_id: string; day: string }[]) m.get(x.employee_id)!.push(x.day);
      for (const [id, dates] of m) absences.push({ id, dates });
    }

    // 3) ajustes pontuais: o navegador aplica com o motor de regras
    edits = r.edits;
    for (const j of edits) said.push(`${nameOf(j.id)}: ${shiftName(j.code)} em ${Engine.fmtDM(j.date)}`);
    revalidatePath('/app/equipe');
  }

  const hasOther = said.length > 0 || r.answer || r.unknown.length;
  if (!hasOther && !notes.length) return { ok: false, error: 'Não entendi. Tente “Ana folga sábado”, “Bruno de férias de 10 a 14”, “troca Ana e Diego na sexta” ou pergunte “quem trabalha no domingo?”.' };
  return { ok: true, via: r.via, answer: r.answer, said, unknown: r.unknown, notes, updates, absences, edits, consulted: r.consulted };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
'use server';

import { revalidatePath } from 'next/cache';
import { getContext } from '@/lib/context';
import { createClient } from '@/lib/supabase/server';
import { ISO_RE, UUID_RE } from '@/lib/mapping';

export type SaveRulesResult = { ok: true } | { ok: false; error: string };

export interface ShiftInput {
  id: string;
  name: string;
  start: string;
  end: string;
  brk: number;
  min: number;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const bool = (v: unknown) => v === true;
const int = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

// Piso legal por data de início do regime (EC 141/2026, art. 6º): a empresa pode ser mais rígida, nunca mais frouxa.
function legalMaxHours(de: string): number {
  if (de && de >= '2027-12-16') return 40;
  if (de && de >= '2026-12-16') return 42;
  return 44;
}
function legalMinOffs(de: string): number {
  return de && de >= '2026-12-16' ? 2 : 1;
}

// Só aceita as chaves conhecidas, com tipo e faixa conferidos. Nunca grava o que veio do navegador sem checar.
function sanitizeRules(input: any): { rules?: Record<string, any>; error?: string } {
  const r = input ?? {};
  const transicao: any[] = [];
  for (const t of Array.isArray(r.transicao) ? r.transicao.slice(0, 6) : []) {
    const de = typeof t.de === 'string' && ISO_RE.test(t.de) ? t.de : '';
    const ate = typeof t.ate === 'string' && ISO_RE.test(t.ate) ? t.ate : '';
    const maxHorasSemana = int(t.maxHorasSemana, 20, 44, 44);
    const minFolgas = int(t.minFolgas, 0, 4, 1);
    if (maxHorasSemana > legalMaxHours(de)) {
      return { error: `A partir de ${de ? de.split('-').reverse().join('/') : 'o início'} o teto da lei é ${legalMaxHours(de)}h por semana (EC 141/2026). Você pode ser mais rígido, não mais frouxo.` };
    }
    if (minFolgas < legalMinOffs(de)) {
      return { error: `A partir de ${de ? de.split('-').reverse().join('/') : 'o início'} são no mínimo ${legalMinOffs(de)} folga(s) por semana (EC 141/2026).` };
    }
    transicao.push({ de, ate, maxHorasSemana, minFolgas, divisor: int(t.divisor, 150, 260, 220) });
  }
  if (transicao.length === 0) return { error: 'O regime de transição precisa ter pelo menos uma linha.' };

  const feriados = (Array.isArray(r.feriados) ? r.feriados : []).filter((d: unknown) => typeof d === 'string' && ISO_RE.test(d)).slice(0, 60);
  const atividades = ['comercio', 'autorizada', 'industria', 'servicos', 'outra'];

  return {
    rules: {
      transicao,
      vigenciaConfirmada: bool(r.vigenciaConfirmada),
      maxDiasSeguidos: int(r.maxDiasSeguidos, 3, 6, 6),
      maxHorasDia: int(r.maxHorasDia, 4, 8, 8),
      compensacaoValida: bool(r.compensacaoValida),
      minDescansoHoras: int(r.minDescansoHoras, 11, 16, 11),
      domingoACada: int(r.domingoACada, 0, 8, 3),
      intervaloReduzido: bool(r.intervaloReduzido),
      flexibilizacao: bool(r.flexibilizacao),
      liminar8h24: bool(r.liminar8h24),
      aplicarArt386: bool(r.aplicarArt386),
      atividade: atividades.includes(r.atividade) ? r.atividade : 'comercio',
      cctFeriados: bool(r.cctFeriados),
      feriados: [...new Set(feriados)].sort(),
      permitirExtras: bool(r.permitirExtras),
      adicionalHE: int(r.adicionalHE, 50, 100, 50),
      extrasModo: r.extrasModo === 'banco' ? 'banco' : 'pagar',
      bancoPrazo: ['mes', 'seis', 'ano'].includes(r.bancoPrazo) ? r.bancoPrazo : 'mes',
      alvoFolgas: 2,
    },
  };
}

export async function saveRules(rulesInput: any, shiftsInput: ShiftInput[]): Promise<SaveRulesResult> {
  const ctx = await getContext();
  if (!ctx.canEditRules) return { ok: false, error: 'Só dono e administrador editam as regras.' };

  const clean = sanitizeRules(rulesInput);
  if (!clean.rules) return { ok: false, error: clean.error ?? 'Regras inválidas.' };

  if (!Array.isArray(shiftsInput) || shiftsInput.length === 0 || shiftsInput.length > 12) {
    return { ok: false, error: 'Mantenha entre 1 e 12 turnos.' };
  }
  const shifts: ShiftInput[] = [];
  for (const s of shiftsInput) {
    const name = String(s.name ?? '').trim();
    if (!UUID_RE.test(String(s.id)) || name.length < 1 || name.length > 40 || !TIME_RE.test(s.start) || !TIME_RE.test(s.end)) {
      return { ok: false, error: 'Confira os turnos: nome e horários precisam estar preenchidos.' };
    }
    shifts.push({ id: s.id, name, start: s.start, end: s.end, brk: int(s.brk, 0, 240, 60), min: int(s.min, 0, 50, 0) });
  }

  const supabase = await createClient();

  // Turnos removidos: só pode apagar se nenhuma escala usa (senão a escala viraria "folga" sem aviso).
  const { data: existing } = await supabase.from('shift_templates').select('id, name').eq('organization_id', ctx.orgId);
  const keep = new Set(shifts.map((s) => s.id));
  for (const old of existing ?? []) {
    if (keep.has(old.id)) continue;
    const { count } = await supabase.from('assignments').select('id', { count: 'exact', head: true }).eq('shift_id', old.id);
    if (count && count > 0) return { ok: false, error: `O turno “${old.name}” está em uso em escalas e não pode ser removido.` };
  }

  const rows = shifts.map((s, i) => ({
    id: s.id,
    organization_id: ctx.orgId,
    name: s.name,
    start_time: s.start,
    end_time: s.end,
    break_minutes: s.brk,
    min_people: s.min,
    sort_order: i + 1,
  }));
  const { error: upErr } = await supabase.from('shift_templates').upsert(rows, { onConflict: 'id' });
  if (upErr) return { ok: false, error: 'Não foi possível salvar os turnos.' };

  for (const old of existing ?? []) {
    if (!keep.has(old.id)) await supabase.from('shift_templates').delete().eq('id', old.id).eq('organization_id', ctx.orgId);
  }

  const { data: active } = await supabase.from('rule_sets').select('id').eq('organization_id', ctx.orgId).eq('is_active', true).order('version', { ascending: false }).limit(1).maybeSingle();
  const confirmed = clean.rules.vigenciaConfirmada;
  if (active) {
    const { error } = await supabase
      .from('rule_sets')
      .update({ params: clean.rules, confirmed_by: confirmed ? ctx.userId : null, confirmed_at: confirmed ? new Date().toISOString() : null })
      .eq('id', active.id);
    if (error) return { ok: false, error: 'Não foi possível salvar as regras.' };
  } else {
    const { error } = await supabase.from('rule_sets').insert({
      organization_id: ctx.orgId,
      version: 1,
      params: clean.rules,
      confirmed_by: confirmed ? ctx.userId : null,
      confirmed_at: confirmed ? new Date().toISOString() : null,
    });
    if (error) return { ok: false, error: 'Não foi possível salvar as regras.' };
  }

  revalidatePath('/app', 'layout');
  return { ok: true };
}

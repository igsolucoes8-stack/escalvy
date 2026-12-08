/* eslint-disable @typescript-eslint/no-explicit-any */
import Engine from '@/engine/engine';

// Regras da empresa = padrão do motor + atividade da empresa + o que ela salvou em Regras.
export function rulesFromParams(params: any, activity: string): Record<string, any> {
  const base = JSON.parse(JSON.stringify(Engine.DEFAULT_RULES));
  const merged = { ...base, atividade: activity, ...(params ?? {}) };
  if (!Array.isArray(merged.transicao) || merged.transicao.length === 0) {
    merged.transicao = JSON.parse(JSON.stringify(Engine.TRANSICAO_PADRAO));
  }
  if (!Array.isArray(merged.feriados)) merged.feriados = [];
  return merged;
}

// Funcionário do banco -> formato que o motor entende.
export function toEngineEmployee(e: any, comp?: any) {
  return {
    id: e.id,
    name: e.name,
    role: e.job_title ?? '',
    turno: e.preferred_shift_id ?? '',
    folgaFixa: e.fixed_days_off ?? [],
    sexo: e.sex ?? '',
    nascimento: e.birth_date ?? '',
    aprendiz: !!e.is_apprentice,
    aprendizFundamental: !!e.apprentice_primary_edu,
    domingoQuinzenal: !!e.sunday_rotation_biweekly,
    horasContrato: e.contract_weekly_hours != null ? Number(e.contract_weekly_hours) : '',
    salario: comp?.monthly_salary != null ? Number(comp.monthly_salary) : '',
    saldoBanco: comp?.bank_balance_h != null ? Number(comp.bank_balance_h) : 0,
  };
}

// Turno do banco (time = "HH:MM:SS") -> formato do motor.
export function toEngineShift(s: any) {
  return {
    id: s.id,
    name: s.name,
    start: String(s.start_time).slice(0, 5),
    end: String(s.end_time).slice(0, 5),
    brk: s.break_minutes,
    min: s.min_people,
  };
}

export const DOW_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

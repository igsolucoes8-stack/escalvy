/* eslint-disable @typescript-eslint/no-explicit-any */
// Alterações propostas pela IA (fase 2). Regras de segurança:
//  1) a IA só PROPÕE: cada proposta guarda o valor de antes e o de depois; nada é gravado aqui sem confirmação;
//  2) lista fechada de campos; exclusão, usuários, convites, cobrança e confirmações legais ficam de fora;
//  3) gravar e desfazer usam a sessão do usuário (RLS), conferem o papel e só trocam um valor se ele ainda for
//     o esperado (se outra pessoa mudou no meio, não sobrescreve);
//  4) os textos da prévia são montados pelo código, a partir dos dados, nunca pelo modelo.
import Engine from '@/engine/engine';
import type { Ctx } from '@/lib/context';
import type { AiTool, ToolOutput } from '@/lib/ai-data';
import { rulesFromParams, toEngineShift, DOW_SHORT, ISO_RE, UUID_RE } from '@/lib/mapping';

const E = Engine;
const MAX_CHANGES = 40; // alterações de cadastro por pedido
const MAX_ABSENCES = 200; // dias de ausência por pedido

type Fields = Record<string, any>;
export type Change =
  | { kind: 'employee' | 'compensation' | 'shift'; id: string; name: string; from: Fields; to: Fields }
  | { kind: 'rules'; from: Fields; to: Fields }
  | { kind: 'absence'; id: string; name: string; day: string; from: { reason: string | null } | null; to: { reason: string | null } | null };

const EMPLOYEE_FIELDS = ['name', 'job_title', 'email', 'phone', 'sex', 'birth_date', 'contract_weekly_hours', 'preferred_shift_id', 'fixed_days_off', 'is_apprentice', 'apprentice_primary_edu', 'sunday_rotation_biweekly'];
const COMP_FIELDS = ['monthly_salary', 'bank_balance_h'];
const SHIFT_FIELDS = ['name', 'start_time', 'end_time', 'break_minutes', 'min_people'];
// Só ajustes de operação. Regime de transição e declarações legais (convenção, liminar, vigência) ficam na tela Regras.
const RULE_FIELDS = ['maxDiasSeguidos', 'maxHorasDia', 'minDescansoHoras', 'domingoACada', 'permitirExtras', 'adicionalHE', 'extrasModo', 'bancoPrazo', 'feriados'];

const LABEL: Fields = {
  name: 'nome', job_title: 'cargo', email: 'e-mail', phone: 'telefone', sex: 'sexo', birth_date: 'nascimento',
  contract_weekly_hours: 'jornada contratada', preferred_shift_id: 'turno fixo', fixed_days_off: 'folga fixa',
  is_apprentice: 'aprendiz', apprentice_primary_edu: 'fundamental completo', sunday_rotation_biweekly: 'domingo quinzenal',
  monthly_salary: 'salário', bank_balance_h: 'banco de horas', start_time: 'entrada', end_time: 'saída',
  break_minutes: 'intervalo (min)', min_people: 'mínimo de pessoas', maxDiasSeguidos: 'máximo de dias seguidos',
  maxHorasDia: 'máximo de horas por dia', minDescansoHoras: 'descanso mínimo entre jornadas (h)', domingoACada: 'folga no domingo a cada (semanas)',
  permitirExtras: 'permite hora extra', adicionalHE: 'adicional de hora extra (%)', extrasModo: 'destino das extras', bancoPrazo: 'prazo do banco de horas', feriados: 'feriados',
};

// mesmo valor vindo do banco e da proposta: "08:00:00" = "08:00", numérico em texto = número, ordem de listas não importa
export function norm(key: string, v: any): any {
  if (v === undefined || v === null) return null;
  if (key === 'start_time' || key === 'end_time') return String(v).slice(0, 5);
  if (['contract_weekly_hours', 'monthly_salary', 'bank_balance_h', 'break_minutes', 'min_people'].includes(key)) return Number(v);
  if (Array.isArray(v)) return [...v].sort();
  if (key === 'sex') return String(v).trim();
  return v;
}
const same = (key: string, a: any, b: any) => JSON.stringify(norm(key, a)) === JSON.stringify(norm(key, b));

const pick = (o: Fields, keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => keys.includes(k)));

function one(res: { data: any; error: any }): any {
  if (res.error) throw new Error(res.error.message ?? 'consulta falhou');
  return Array.isArray(res.data) ? (res.data[0] ?? null) : res.data;
}

// ---------- descrição (prévia) ----------
function show(key: string, v: any, shiftName: (id: string) => string): string {
  const n = norm(key, v);
  if (n === null || n === '') return 'nenhum';
  if (key === 'preferred_shift_id') return shiftName(n) || 'turno';
  if (key === 'fixed_days_off') return n.length ? n.map((d: number) => DOW_SHORT[d]).join(', ') : 'nenhuma';
  if (typeof n === 'boolean') return n ? 'sim' : 'não';
  if (key === 'birth_date') return E.fmtBR(n);
  if (key === 'monthly_salary') return Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  if (key === 'contract_weekly_hours' || key === 'bank_balance_h') return E.fmtH(n);
  if (key === 'extrasModo') return n === 'banco' ? 'banco de horas' : 'pagar';
  if (key === 'bancoPrazo') return n === 'mes' ? 'no mês' : n === 'seis' ? 'em 6 meses' : 'em 1 ano';
  return String(n);
}

export function describeChanges(changes: Change[], shifts: { id: string; name: string }[]): string[] {
  const shiftName = (id: string) => shifts.find((s) => s.id === id)?.name ?? '';
  const lines: string[] = [];
  const abs = new Map<string, { name: string; add: boolean; reason: string | null; days: string[] }>();
  for (const c of changes) {
    if (c.kind === 'absence') {
      const add = !!c.to;
      const key = `${c.id}|${add}|${c.to?.reason ?? ''}`;
      const g = abs.get(key) ?? { name: c.name, add, reason: c.to?.reason ?? null, days: [] };
      g.days.push(c.day);
      abs.set(key, g);
      continue;
    }
    const who = c.kind === 'rules' ? 'Regras' : c.kind === 'shift' ? `Turno ${c.name}` : c.name;
    for (const k of Object.keys(c.to)) {
      if (k === 'feriados') {
        const a: string[] = c.from.feriados ?? [], b: string[] = c.to.feriados ?? [];
        const add = b.filter((d) => !a.includes(d)), rm = a.filter((d) => !b.includes(d));
        if (add.length) lines.push(`${who} — adicionar feriado: ${add.map((d) => E.fmtBR(d)).join(', ')}`);
        if (rm.length) lines.push(`${who} — remover feriado: ${rm.map((d) => E.fmtBR(d)).join(', ')}`);
      } else lines.push(`${who} — ${LABEL[k] ?? k}: ${show(k, c.from[k], shiftName)} → ${show(k, c.to[k], shiftName)}`);
    }
  }
  for (const g of abs.values()) {
    const days = g.days.sort().map((d) => E.fmtDM(d));
    const txt = days.length > 8 ? `${days.length} dias, de ${days[0]} a ${days[days.length - 1]}` : days.join(', ');
    lines.push(g.add ? `${g.name} — não trabalha em ${txt}${g.reason ? ` (${g.reason})` : ''}` : `${g.name} — volta a poder trabalhar em ${txt}`);
  }
  return lines;
}

// ---------- o que a escala aberta precisa saber para a prévia ----------
const ENGINE_KEY: Fields = {
  name: 'name', job_title: 'role', preferred_shift_id: 'turno', fixed_days_off: 'folgaFixa', sex: 'sexo', birth_date: 'nascimento',
  is_apprentice: 'aprendiz', apprentice_primary_edu: 'aprendizFundamental', sunday_rotation_biweekly: 'domingoQuinzenal',
  contract_weekly_hours: 'horasContrato', monthly_salary: 'salario', bank_balance_h: 'saldoBanco',
};
export interface Patches {
  employees: Record<string, Fields>;
  addDays: Record<string, string[]>;
  removeDays: Record<string, string[]>;
  shifts: Record<string, Fields>;
  rules: Fields;
}
export function patchesFor(changes: Change[], currentShifts: any[]): Patches {
  const p: Patches = { employees: {}, addDays: {}, removeDays: {}, shifts: {}, rules: {} };
  for (const c of changes) {
    if (c.kind === 'employee' || c.kind === 'compensation') {
      for (const [k, v] of Object.entries(c.to)) {
        const ek = ENGINE_KEY[k];
        if (!ek) continue;
        const value = v ?? (k === 'fixed_days_off' ? [] : k === 'bank_balance_h' ? 0 : typeof v === 'boolean' ? false : '');
        p.employees[c.id] = { ...p.employees[c.id], [ek]: value };
      }
    } else if (c.kind === 'absence') {
      const bag = c.to ? p.addDays : p.removeDays;
      (bag[c.id] = bag[c.id] ?? []).push(c.day);
    } else if (c.kind === 'shift') {
      const cur = currentShifts.find((s) => s.id === c.id);
      if (cur) p.shifts[c.id] = toEngineShift({ ...cur, ...c.to });
    } else Object.assign(p.rules, c.to);
  }
  return p;
}

// ---------- gravação e reversão ----------
// Troca "expect" por "next". Devolve null se deu certo, ou o motivo para não ter gravado.
export async function writeChange(ctx: Ctx, supabase: any, change: Change, direction: 'apply' | 'undo', dryRun = false): Promise<string | null> {
  const expect: any = direction === 'apply' ? change.from : change.to;
  const next: any = direction === 'apply' ? change.to : change.from;
  const stale = 'o dado mudou depois da proposta';
  const denied = 'seu perfil não permite essa alteração';

  if (change.kind === 'absence') {
    if (!ctx.canEditTeam) return denied;
    const cur = one(await supabase.from('employee_absences').select('employee_id, day, reason').eq('organization_id', ctx.orgId).eq('employee_id', change.id).eq('day', change.day));
    if (!!cur !== !!expect || (cur && expect && (cur.reason ?? null) !== (expect.reason ?? null))) return stale;
    if (dryRun) return null;
    const res = next
      ? await supabase.from('employee_absences').upsert({ organization_id: ctx.orgId, employee_id: change.id, day: change.day, reason: next.reason, created_by: ctx.userId }, { onConflict: 'employee_id,day' })
      : await supabase.from('employee_absences').delete().eq('organization_id', ctx.orgId).eq('employee_id', change.id).eq('day', change.day);
    return res.error ? 'o banco recusou a gravação' : null;
  }

  if (change.kind === 'rules') {
    if (!ctx.canEditRules) return denied;
    const cur = one(await supabase.from('rule_sets').select('id, params').eq('organization_id', ctx.orgId).eq('is_active', true).order('version', { ascending: false }).limit(1));
    const now = rulesFromParams(cur?.params, ctx.activity);
    const keys = Object.keys(pick(next, RULE_FIELDS));
    if (!keys.length) return 'nada para gravar';
    if (keys.some((k) => !same(k, now[k], expect[k]))) return stale;
    if (dryRun) return null;
    const params = { ...(cur?.params ?? rulesFromParams(null, ctx.activity)), ...pick(next, RULE_FIELDS) };
    const res = cur
      ? await supabase.from('rule_sets').update({ params }).eq('id', cur.id).eq('organization_id', ctx.orgId).select('id')
      : await supabase.from('rule_sets').insert({ organization_id: ctx.orgId, version: 1, params }).select('id');
    return res.error || !res.data?.length ? denied : null;
  }

  const spec =
    change.kind === 'employee'
      ? { table: 'employees', key: 'id', fields: EMPLOYEE_FIELDS, allowed: ctx.canEditTeam }
      : change.kind === 'shift'
        ? { table: 'shift_templates', key: 'id', fields: SHIFT_FIELDS, allowed: ctx.canEditRules }
        : { table: 'employee_compensation', key: 'employee_id', fields: COMP_FIELDS, allowed: ctx.canSeeSalary && ctx.canEditTeam };
  if (!spec.allowed) return denied;
  const patch = pick(next, spec.fields);
  if (!Object.keys(patch).length) return 'nada para gravar';
  const cur = one(await supabase.from(spec.table).select([spec.key, ...spec.fields].join(', ')).eq('organization_id', ctx.orgId).eq(spec.key, change.id));
  // quem ainda não tem registro de remuneração conta como salário vazio e banco zerado
  const base = cur ?? (change.kind === 'compensation' ? { monthly_salary: null, bank_balance_h: 0 } : null);
  if (!base) return 'registro não encontrado';
  if (Object.keys(patch).some((k) => !same(k, base[k], expect[k]))) return stale;
  if (dryRun) return null;
  const res =
    change.kind === 'compensation'
      ? await supabase.from(spec.table).upsert({ employee_id: change.id, organization_id: ctx.orgId, monthly_salary: base.monthly_salary, bank_balance_h: base.bank_balance_h ?? 0, ...patch, ...(patch.bank_balance_h === null ? { bank_balance_h: 0 } : {}) }, { onConflict: 'employee_id' }).select('employee_id')
      : await supabase.from(spec.table).update(patch).eq(spec.key, change.id).eq('organization_id', ctx.orgId).select(spec.key);
  if (res.error) return 'o banco recusou a gravação';
  return res.data?.length ? null : denied;
}

// Aplica tudo ou nada: confere todas antes; se alguma falhar no meio, desfaz as que já foram.
export async function applyAll(ctx: Ctx, supabase: any, changes: Change[]): Promise<string | null> {
  for (const c of changes) {
    const why = await writeChange(ctx, supabase, c, 'apply', true);
    if (why) return why;
  }
  const done: Change[] = [];
  for (const c of changes) {
    const why = await writeChange(ctx, supabase, c, 'apply');
    if (why) {
      for (const d of done.reverse()) await writeChange(ctx, supabase, d, 'undo');
      return why;
    }
    done.push(c);
  }
  return null;
}

// ---------- coleta das propostas ----------
const prop = (type: string | string[], description: string) => ({ type, description });
const schema = (properties: Fields, required: string[] = []): AiTool['input_schema'] => ({ type: 'object', properties, required, additionalProperties: false });
const isDate = (d: unknown): d is string => typeof d === 'string' && ISO_RE.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d;

export function createProposer(ctx: Ctx, supabase: any) {
  const changes: Change[] = [];
  const defs: AiTool[] = [];
  const note = 'Nada é salvo: vira uma prévia que o usuário confirma ou descarta. Envie só os campos que mudam.';

  if (ctx.canEditTeam) {
    defs.push({
      name: 'propor_funcionario',
      description: `Propõe alterar o cadastro de um funcionário existente. ${note}`,
      input_schema: schema(
        {
          funcionario_id: prop('string', 'id do funcionário'),
          nome: prop('string', 'novo nome'),
          cargo: prop(['string', 'null'], 'cargo'),
          email: prop(['string', 'null'], 'e-mail de contato'),
          telefone: prop(['string', 'null'], 'telefone'),
          sexo: prop(['string', 'null'], 'F ou M'),
          nascimento: prop(['string', 'null'], 'AAAA-MM-DD'),
          jornada_semanal: prop(['number', 'null'], 'horas por semana (1 a 44); null volta ao padrão do regime'),
          turno_fixo_id: prop(['string', 'null'], 'id do turno; null tira'),
          folga_fixa: { type: 'array', items: { type: 'integer' }, description: 'lista completa de dias de folga fixa (0=domingo a 6=sábado); [] tira' },
          aprendiz: prop('boolean', 'é jovem aprendiz'),
          fundamental_completo: prop('boolean', 'aprendiz com fundamental completo'),
          domingo_quinzenal: prop('boolean', 'folga em domingos alternados'),
        },
        ['funcionario_id'],
      ),
    });
  }
  if (ctx.canEditTeam && ctx.canSeeSalary) {
    defs.push({
      name: 'propor_remuneracao',
      description: `Propõe alterar salário mensal ou saldo do banco de horas de um funcionário. ${note}`,
      input_schema: schema({ funcionario_id: prop('string', 'id do funcionário'), salario: prop(['number', 'null'], 'salário mensal em reais'), banco_horas: prop('number', 'saldo do banco em horas') }, ['funcionario_id']),
    });
  }
  if (ctx.canEditRules) {
    defs.push(
      {
        name: 'propor_turno',
        description: `Propõe alterar um turno existente. ${note}`,
        input_schema: schema({ turno_id: prop('string', 'id do turno'), nome: prop('string', 'nome'), entrada: prop('string', 'HH:MM'), saida: prop('string', 'HH:MM'), intervalo_min: prop('integer', 'minutos de intervalo'), minimo_pessoas: prop('integer', 'mínimo de pessoas') }, ['turno_id']),
      },
      {
        name: 'propor_regras',
        description: `Propõe mudar regras de operação e feriados. Confirmações legais, convenção e regime de transição não podem ser mudados por aqui. ${note}`,
        input_schema: schema({
          maximo_dias_seguidos: prop('integer', '3 a 6'),
          maximo_horas_dia: prop('integer', '4 a 8'),
          descanso_minimo_horas: prop('integer', '11 a 16'),
          domingo_a_cada_semanas: prop('integer', '1 a 3'),
          permitir_hora_extra: prop('boolean', 'permitir hora extra'),
          adicional_hora_extra: prop('integer', '50 a 100'),
          destino_extras: prop('string', '"pagar" ou "banco"'),
          prazo_banco: prop('string', '"mes", "seis" ou "ano"'),
          adicionar_feriados: { type: 'array', items: { type: 'string' }, description: 'datas AAAA-MM-DD' },
          remover_feriados: { type: 'array', items: { type: 'string' }, description: 'datas AAAA-MM-DD' },
        }),
      },
    );
  }

  const employee = async (id: string) =>
    one(await supabase.from('employees').select(['id', ...EMPLOYEE_FIELDS].join(', ')).eq('organization_id', ctx.orgId).eq('id', id));
  const shiftRows = async (): Promise<any[]> => (await supabase.from('shift_templates').select(['id', ...SHIFT_FIELDS].join(', ')).eq('organization_id', ctx.orgId)).data ?? [];

  // guarda só o que de fato muda; duas propostas para o mesmo registro viram uma
  function record(kind: 'employee' | 'compensation' | 'shift' | 'rules', id: string, name: string, cur: Fields, wanted: Fields): string {
    const prev = changes.find((c) => c.kind === kind && (kind === 'rules' || (c as any).id === id)) as any;
    const from: Fields = { ...(prev?.from ?? {}) };
    const to: Fields = { ...(prev?.to ?? {}) };
    for (const [k, v] of Object.entries(wanted)) {
      const original = k in from ? from[k] : norm(k, cur[k]);
      if (same(k, original, v)) {
        delete from[k];
        delete to[k];
      } else {
        from[k] = original;
        to[k] = norm(k, v);
      }
    }
    if (prev) changes.splice(changes.indexOf(prev), 1);
    if (!Object.keys(to).length) return 'Nada a mudar: os valores já são esses.';
    if (changes.filter((c) => c.kind !== 'absence').length >= MAX_CHANGES) return `Limite de ${MAX_CHANGES} alterações por pedido. Peça o restante depois.`;
    changes.push((kind === 'rules' ? { kind, from, to } : { kind, id, name, from, to }) as Change);
    return `Proposta registrada (${describeChanges([changes[changes.length - 1]], []).join('; ')}). Aguarda a confirmação do usuário; nada foi salvo.`;
  }

  const handlers: Record<string, (i: any) => Promise<string>> = {
    async propor_funcionario(i) {
      const id = String(i.funcionario_id ?? '');
      const cur = UUID_RE.test(id) ? await employee(id) : null;
      if (!cur) return 'ERRO: funcionário não encontrado. Use o id de listar_funcionarios.';
      const w: Fields = {};
      const text = (v: unknown, max: number) => (v === null || String(v).trim() === '' ? null : String(v).trim().slice(0, max));
      if (i.nome !== undefined) {
        const n = String(i.nome ?? '').trim();
        if (!n || n.length > 120) return 'ERRO: nome inválido.';
        w.name = n;
      }
      if (i.cargo !== undefined) w.job_title = text(i.cargo, 80);
      if (i.email !== undefined) {
        w.email = text(i.email, 120);
        if (w.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(w.email)) return 'ERRO: e-mail inválido.';
      }
      if (i.telefone !== undefined) w.phone = text(i.telefone, 30);
      if (i.sexo !== undefined) {
        if (i.sexo !== null && i.sexo !== 'F' && i.sexo !== 'M') return 'ERRO: sexo deve ser F ou M.';
        w.sex = i.sexo;
      }
      if (i.nascimento !== undefined) {
        if (i.nascimento !== null) {
          if (!isDate(i.nascimento) || i.nascimento < '1920-01-01') return 'ERRO: data de nascimento inválida.';
          const limit = new Date();
          limit.setFullYear(limit.getFullYear() - 14);
          if (i.nascimento > limit.toISOString().slice(0, 10)) return 'ERRO: menor de 14 anos não pode ser cadastrado como funcionário.';
        }
        w.birth_date = i.nascimento;
      }
      if (i.jornada_semanal !== undefined) {
        const h = i.jornada_semanal;
        if (h !== null && !(typeof h === 'number' && h >= 1 && h <= 44)) return 'ERRO: a jornada deve ficar entre 1 e 44 horas por semana.';
        w.contract_weekly_hours = h;
      }
      if (i.turno_fixo_id !== undefined) {
        if (i.turno_fixo_id !== null && !(await shiftRows()).some((s) => s.id === i.turno_fixo_id)) return 'ERRO: turno não encontrado. Use o id de listar_turnos.';
        w.preferred_shift_id = i.turno_fixo_id;
      }
      if (i.folga_fixa !== undefined) {
        const d = i.folga_fixa;
        if (!Array.isArray(d) || d.some((x) => !Number.isInteger(x) || x < 0 || x > 6) || new Set(d).size > 5) return 'ERRO: folga fixa inválida (dias de 0 a 6, no máximo 5).';
        w.fixed_days_off = [...new Set<number>(d)].sort();
      }
      if (i.aprendiz !== undefined) w.is_apprentice = !!i.aprendiz;
      if (i.fundamental_completo !== undefined) w.apprentice_primary_edu = !!i.fundamental_completo;
      if (i.domingo_quinzenal !== undefined) w.sunday_rotation_biweekly = !!i.domingo_quinzenal;
      return record('employee', id, cur.name, cur, w);
    },

    async propor_remuneracao(i) {
      const id = String(i.funcionario_id ?? '');
      const cur = UUID_RE.test(id) ? await employee(id) : null;
      if (!cur) return 'ERRO: funcionário não encontrado.';
      const comp = one(await supabase.from('employee_compensation').select('employee_id, monthly_salary, bank_balance_h').eq('organization_id', ctx.orgId).eq('employee_id', id)) ?? { monthly_salary: null, bank_balance_h: 0 };
      const w: Fields = {};
      if (i.salario !== undefined) {
        if (i.salario !== null && !(typeof i.salario === 'number' && i.salario >= 0 && i.salario <= 1_000_000)) return 'ERRO: salário inválido.';
        w.monthly_salary = i.salario;
      }
      if (i.banco_horas !== undefined) {
        if (!(typeof i.banco_horas === 'number' && Math.abs(i.banco_horas) <= 2000)) return 'ERRO: saldo de banco inválido.';
        w.bank_balance_h = i.banco_horas;
      }
      return record('compensation', id, cur.name, comp, w);
    },

    async propor_turno(i) {
      const list = await shiftRows();
      const cur = list.find((s) => s.id === i.turno_id);
      if (!cur) return 'ERRO: turno não encontrado. Use o id de listar_turnos.';
      const w: Fields = {};
      const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
      if (i.nome !== undefined) {
        const n = String(i.nome).trim();
        if (!n || n.length > 40) return 'ERRO: nome de turno inválido.';
        w.name = n;
      }
      for (const [arg, col] of [['entrada', 'start_time'], ['saida', 'end_time']] as const) {
        if (i[arg] === undefined) continue;
        if (!TIME.test(String(i[arg]))) return 'ERRO: horário no formato HH:MM.';
        w[col] = i[arg];
      }
      if (i.intervalo_min !== undefined) {
        if (!Number.isInteger(i.intervalo_min) || i.intervalo_min < 0 || i.intervalo_min > 240) return 'ERRO: intervalo inválido.';
        w.break_minutes = i.intervalo_min;
      }
      if (i.minimo_pessoas !== undefined) {
        if (!Number.isInteger(i.minimo_pessoas) || i.minimo_pessoas < 0 || i.minimo_pessoas > 50) return 'ERRO: mínimo de pessoas inválido.';
        w.min_people = i.minimo_pessoas;
      }
      // o próprio motor diz se o turno novo é permitido
      const set = one(await supabase.from('rule_sets').select('params').eq('organization_id', ctx.orgId).eq('is_active', true).order('version', { ascending: false }).limit(1));
      const rules = rulesFromParams(set?.params, ctx.activity);
      const today = new Date().toISOString().slice(0, 10);
      const ectx = E.makeCtx({ rules, shifts: [toEngineShift({ ...cur, ...w })], employees: [], start: E.mondayOnOrAfter(today), weeks: 1 });
      const s = ectx.shifts[0];
      const cap = ectx.capDia(ectx.dates[E.PAD]);
      if (!(s.netH > 0)) return 'ERRO: o turno precisa ter tempo de trabalho.';
      if (s.netH > cap + 1e-9) return `ERRO: não permitido. O turno teria ${E.fmtH(s.netH)} de trabalho e o limite diário é ${E.fmtH(cap)}.`;
      if (s.brk < s.needBrk) return `ERRO: não permitido. Esse turno exige intervalo de pelo menos ${s.needBrk} minutos.`;
      return record('shift', cur.id, cur.name, cur, w);
    },

    async propor_regras(i) {
      const set = one(await supabase.from('rule_sets').select('params').eq('organization_id', ctx.orgId).eq('is_active', true).order('version', { ascending: false }).limit(1));
      const cur = rulesFromParams(set?.params, ctx.activity);
      const w: Fields = {};
      const range: [string, string, number, number][] = [
        ['maximo_dias_seguidos', 'maxDiasSeguidos', 3, 6],
        ['maximo_horas_dia', 'maxHorasDia', 4, 8],
        ['descanso_minimo_horas', 'minDescansoHoras', 11, 16],
        ['domingo_a_cada_semanas', 'domingoACada', 1, 3],
        ['adicional_hora_extra', 'adicionalHE', 50, 100],
      ];
      for (const [arg, key, lo, hi] of range) {
        if (i[arg] === undefined) continue;
        if (!Number.isInteger(i[arg]) || i[arg] < lo || i[arg] > hi) return `ERRO: não permitido. ${LABEL[key]} deve ficar entre ${lo} e ${hi}.`;
        w[key] = i[arg];
      }
      if (i.permitir_hora_extra !== undefined) w.permitirExtras = !!i.permitir_hora_extra;
      if (i.destino_extras !== undefined) {
        if (i.destino_extras !== 'pagar' && i.destino_extras !== 'banco') return 'ERRO: destino das extras é "pagar" ou "banco".';
        w.extrasModo = i.destino_extras;
      }
      if (i.prazo_banco !== undefined) {
        if (!['mes', 'seis', 'ano'].includes(i.prazo_banco)) return 'ERRO: prazo do banco é "mes", "seis" ou "ano".';
        w.bancoPrazo = i.prazo_banco;
      }
      if (i.adicionar_feriados !== undefined || i.remover_feriados !== undefined) {
        const add = i.adicionar_feriados ?? [], rm = i.remover_feriados ?? [];
        if (![add, rm].every((l) => Array.isArray(l) && l.every(isDate))) return 'ERRO: feriados em datas AAAA-MM-DD.';
        const pending = (changes.find((c) => c.kind === 'rules') as any)?.to.feriados;
        const next = [...new Set<string>([...(pending ?? cur.feriados), ...add])].filter((d) => !rm.includes(d)).sort();
        if (next.length > 60) return 'ERRO: no máximo 60 feriados.';
        w.feriados = next;
      }
      return record('rules', '', 'Regras', cur, w);
    },
  };

  return {
    defs,
    changes,
    has: (name: string) => defs.some((d) => d.name === name),

    async run(name: string, input: unknown): Promise<ToolOutput> {
      if (!defs.some((d) => d.name === name)) return { text: 'Ferramenta indisponível para este usuário.', isError: true };
      try {
        const text = await handlers[name](input && typeof input === 'object' ? input : {});
        return text.startsWith('ERRO') ? { text, isError: true } : { text };
      } catch (err) {
        console.warn('[ai] proposta %s falhou:', name, err instanceof Error ? err.message : String(err));
        return { text: 'Não foi possível montar a proposta agora.', isError: true };
      }
    },

    // ausência por data (vem da resposta estruturada do modelo ou do leitor local)
    async absence(id: string, name: string, day: string, op: 'add' | 'remove', reason: string | null) {
      if (!ctx.canEditTeam || changes.filter((c) => c.kind === 'absence').length >= MAX_ABSENCES) return;
      const cur = one(await supabase.from('employee_absences').select('employee_id, day, reason').eq('organization_id', ctx.orgId).eq('employee_id', id).eq('day', day));
      const from = cur ? { reason: cur.reason ?? null } : null;
      const to = op === 'add' ? { reason } : null;
      if (JSON.stringify(from) === JSON.stringify(to)) return;
      const i = changes.findIndex((c) => c.kind === 'absence' && c.id === id && c.day === day);
      if (i >= 0) changes.splice(i, 1);
      changes.push({ kind: 'absence', id, name, day, from, to });
    },
  };
}

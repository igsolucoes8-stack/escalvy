/* eslint-disable @typescript-eslint/no-explicit-any */
// Ferramentas de LEITURA do assistente de IA. Nenhuma grava, apaga ou envia nada.
// Segurança em camadas:
//  1) as consultas rodam com a sessão do usuário (o RLS do banco limita o que cada papel enxerga);
//  2) toda consulta filtra também pela empresa ativa (quem participa de duas empresas não mistura dados);
//  3) salário, usuários e auditoria só existem como ferramenta para quem tem o papel;
//  4) senhas e tokens de convite nunca são consultados.
import Engine from '@/engine/engine';
import { ROLE_LABEL, type Ctx, type Role } from '@/lib/context';
import { buildAssistantContext } from '@/lib/assistant-context';
import { rulesFromParams, ISO_RE, UUID_RE, DOW_SHORT } from '@/lib/mapping';
import { loadBoard } from '@/lib/schedule-data';

const E = Engine;
const MAX_RESULT = 30_000;

export interface AiTool {
  name: string;
  description: string;
  input_schema: { type: 'object'; properties: Record<string, any>; required: string[]; additionalProperties: false };
}

export interface ToolOutput {
  text: string;
  isError?: boolean;
}

const obj = (properties: Record<string, any> = {}): AiTool['input_schema'] => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const dateProp = (description: string) => ({ type: 'string', description: `${description} (AAAA-MM-DD)` });

const canSeeUsers = (ctx: Ctx) => ctx.canManageUsers;
const canSeeAudit = (ctx: Ctx) => ctx.role === 'owner' || ctx.role === 'admin' || ctx.role === 'hr';

export function toolsFor(ctx: Ctx): AiTool[] {
  const list: AiTool[] = [
    { name: 'ver_empresa', description: 'Nome, ramo, CNPJ e unidades da empresa, e o papel de quem está perguntando.', input_schema: obj() },
    {
      name: 'listar_funcionarios',
      description: 'Cadastro da equipe: cargo, unidade, jornada contratada, folga fixa, turno preferido, aprendiz, menor de 18, se tem login. Não traz salário nem contato.',
      input_schema: obj({ incluir_inativos: { type: 'boolean', description: 'true para incluir quem foi desativado' } }),
    },
    {
      name: 'ver_dados_pessoais',
      description: 'Data de nascimento, sexo, e-mail e telefone de UM funcionário. Use só se a pergunta precisar desses dados.',
      input_schema: obj({ funcionario_id: { type: 'string', description: 'id retornado por listar_funcionarios' } }),
    },
    { name: 'listar_turnos', description: 'Turnos cadastrados: horário, intervalo e mínimo de pessoas.', input_schema: obj() },
    { name: 'ver_regras', description: 'Regras de jornada em uso pela empresa e feriados.', input_schema: obj() },
    { name: 'listar_escalas', description: 'Todas as escalas já criadas: início, duração, situação (rascunho, em aprovação, publicada).', input_schema: obj() },
    { name: 'ver_escala', description: 'Quem trabalha em cada dia, horas por semana, cobertura e alertas da escala que contém a data. Use para períodos diferentes da escala aberta.', input_schema: obj({ data: dateProp('qualquer data dentro do período desejado') }) },
    { name: 'ver_horas_e_custo', description: 'Horas escaladas, horas extras, horas noturnas e banco de horas por funcionário (e valores em dinheiro, se o papel permitir), da escala que contém a data.', input_schema: obj({ data: dateProp('qualquer data dentro do período desejado') }) },
    { name: 'listar_ausencias', description: 'Ausências por data registradas (férias, atestado etc.) num intervalo.', input_schema: obj({ de: dateProp('início'), ate: dateProp('fim') }) },
  ];
  if (ctx.canSeeSalary) list.push({ name: 'ver_remuneracao', description: 'Salário mensal e saldo do banco de horas de cada funcionário. Use só se a pergunta for sobre remuneração ou custo.', input_schema: obj() });
  if (canSeeUsers(ctx)) list.push({ name: 'listar_usuarios', description: 'Pessoas com acesso ao sistema (nome, e-mail, papel) e convites pendentes.', input_schema: obj() });
  if (canSeeAudit(ctx)) list.push({ name: 'ver_auditoria', description: 'Últimas ações registradas no sistema: quando, quem, o quê.', input_schema: obj({ limite: { type: 'integer', description: 'quantas ações (máximo 50)' } }) });
  return list;
}

const roleName = (r: string) => ROLE_LABEL[r as Role] ?? r;
const br = (d: string) => (d ? E.fmtBR(d.slice(0, 10)) : '—');
const money = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const todayBR = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const isDate = (d: unknown): d is string => typeof d === 'string' && ISO_RE.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z'));

function rows(res: { data: any; error: any }): any[] {
  if (res.error) throw new Error(res.error.message ?? 'consulta falhou');
  return res.data ?? [];
}

export function makeToolRunner(ctx: Ctx, supabase: any) {
  const allowed = new Set(toolsFor(ctx).map((t) => t.name));
  const org = (table: string, cols: string) => supabase.from(table).select(cols).eq('organization_id', ctx.orgId);

  const employees = async (includeInactive = true) => {
    let q = org('employees', 'id, name, job_title, unit_id, user_id, sex, birth_date, email, phone, contract_weekly_hours, preferred_shift_id, fixed_days_off, is_apprentice, apprentice_primary_edu, sunday_rotation_biweekly, active, created_at');
    if (!includeInactive) q = q.eq('active', true);
    return rows(await q.order('name'));
  };

  // escala (do banco) que contém a data pedida
  const scheduleFor = async (date: string) => {
    const list = rows(await org('schedules', 'start_date, weeks, status, unit_id').lte('start_date', date).order('start_date', { ascending: false }).limit(12));
    return list.find((s: any) => (!ctx.unitId || s.unit_id === ctx.unitId) && date < E.addDays(s.start_date, s.weeks * 7)) ?? null;
  };

  const loadPeriod = async (date: string) => {
    const sch = await scheduleFor(date);
    if (!sch) return null;
    const data = await loadBoard(ctx, sch.start_date, supabase);
    const ectx = E.makeCtx({ rules: data.rules, shifts: data.shifts, employees: data.employees, start: sch.start_date, weeks: data.weeks });
    return { sch, data, ectx, grid: E.buildRows(ectx, data.grid) };
  };

  const handlers: Record<string, (input: any) => Promise<string>> = {
    async ver_empresa() {
      const [orgs, units] = await Promise.all([supabase.from('organizations').select('name, activity, cnpj, created_at').eq('id', ctx.orgId), org('units', 'name, city, state')]);
      const o = rows(orgs)[0];
      return [
        `Empresa: ${o?.name ?? ctx.orgName}; ramo: ${o?.activity ?? ctx.activity}; CNPJ: ${o?.cnpj ?? 'não informado'}`,
        `Unidades: ${rows(units).map((u) => `${u.name}${u.city ? ` (${u.city}/${u.state ?? ''})` : ''}`).join('; ') || 'nenhuma'}`,
        `Quem pergunta: ${ctx.fullName} (papel: ${roleName(ctx.role)})`,
      ].join('\n');
    },

    async listar_funcionarios(input) {
      const [list, shifts, units] = await Promise.all([employees(!!input?.incluir_inativos), org('shift_templates', 'id, name'), org('units', 'id, name')]);
      const sh = new Map(rows(shifts).map((s) => [s.id, s.name]));
      const un = new Map(rows(units).map((u) => [u.id, u.name]));
      const today = todayBR();
      if (!list.length) return 'Nenhum funcionário encontrado.';
      return [
        `${list.length} funcionário(s):`,
        ...list.map((e) =>
          [
            `- id ${e.id}: ${e.name}`,
            e.job_title || 'sem cargo',
            e.active ? 'ativo' : 'INATIVO',
            `unidade ${un.get(e.unit_id) ?? '—'}`,
            `jornada contratada ${e.contract_weekly_hours != null ? e.contract_weekly_hours + 'h' : 'padrão do regime'}`,
            `folga fixa ${e.fixed_days_off?.length ? e.fixed_days_off.map((d: number) => DOW_SHORT[d]).join(', ') : 'nenhuma'}`,
            `turno preferido ${sh.get(e.preferred_shift_id) ?? 'nenhum'}`,
            e.is_apprentice ? 'aprendiz' : null,
            e.birth_date ? (E.isMenor({ nascimento: e.birth_date }, today) ? 'menor de 18' : 'maior de idade') : 'nascimento não informado',
            e.user_id ? 'tem login' : 'sem login',
          ]
            .filter(Boolean)
            .join(' | '),
        ),
      ].join('\n');
    },

    async ver_dados_pessoais(input) {
      const id = String(input?.funcionario_id ?? '');
      if (!UUID_RE.test(id)) return 'Id inválido. Use o id retornado por listar_funcionarios.';
      const e = (await employees(true)).find((x) => x.id === id);
      if (!e) return 'Funcionário não encontrado.';
      return `${e.name}: nascimento ${e.birth_date ? br(e.birth_date) : 'não informado'}; sexo ${e.sex ?? 'não informado'}; e-mail ${e.email ?? 'não informado'}; telefone ${e.phone ?? 'não informado'}; aprendiz ${e.is_apprentice ? 'sim' : 'não'}; domingo quinzenal ${e.sunday_rotation_biweekly ? 'sim' : 'não'}; cadastrado em ${br(e.created_at)}.`;
    },

    async ver_remuneracao() {
      const [list, comp] = await Promise.all([employees(false), org('employee_compensation', 'employee_id, monthly_salary, bank_balance_h')]);
      const by = new Map(rows(comp).map((c) => [c.employee_id, c]));
      return list.map((e) => `- ${e.name}: salário ${by.get(e.id)?.monthly_salary != null ? money(Number(by.get(e.id).monthly_salary)) : 'não informado'}; saldo do banco de horas ${E.fmtH(Number(by.get(e.id)?.bank_balance_h ?? 0))}`).join('\n') || 'Nenhum funcionário.';
    },

    async listar_turnos() {
      const list = rows(await org('shift_templates', 'name, start_time, end_time, break_minutes, min_people').order('sort_order'));
      return list.map((s) => `- ${s.name}: ${String(s.start_time).slice(0, 5)} às ${String(s.end_time).slice(0, 5)}, intervalo ${s.break_minutes} min, mínimo ${s.min_people} pessoa(s)`).join('\n') || 'Nenhum turno cadastrado.';
    },

    async ver_regras() {
      const [sets, hol] = await Promise.all([
        org('rule_sets', 'version, params, confirmed_at').eq('is_active', true).order('version', { ascending: false }).limit(1),
        supabase.from('holidays').select('holiday_date, name, scope').or(`organization_id.is.null,organization_id.eq.${ctx.orgId}`).order('holiday_date').limit(60),
      ]);
      const set = rows(sets)[0];
      const R = rulesFromParams(set?.params, ctx.activity);
      return [
        `Regras versão ${set?.version ?? 'padrão'}; convenção coletiva ${set?.confirmed_at ? 'confirmada em ' + br(set.confirmed_at) : 'ainda não confirmada'}.`,
        `Parâmetros (JSON): ${JSON.stringify(R)}`,
        `Feriados na tabela: ${rows(hol).map((h) => `${br(h.holiday_date)} ${h.name}`).join('; ') || 'nenhum'}`,
      ].join('\n');
    },

    async listar_escalas() {
      const list = rows(await org('schedules', 'start_date, weeks, status, version, published_at').order('start_date', { ascending: false }).limit(60));
      const status: Record<string, string> = { draft: 'rascunho', pending_approval: 'em aprovação', published: 'publicada', archived: 'arquivada' };
      return list.map((s) => `- ${br(s.start_date)} a ${br(E.addDays(s.start_date, s.weeks * 7 - 1))}: ${status[s.status] ?? s.status}${s.published_at ? ` em ${br(s.published_at)}` : ''}`).join('\n') || 'Nenhuma escala criada ainda.';
    },

    async ver_escala(input) {
      if (!isDate(input?.data)) return 'Data inválida.';
      const p = await loadPeriod(input.data);
      if (!p) return `Não há escala criada que contenha ${br(input.data)}.`;
      return `Escala de ${br(p.sch.start_date)} (${p.data.weeks} semanas), situação ${p.sch.status}.\n` + buildAssistantContext(p.ectx, p.grid, E.evaluate(p.ectx, p.grid), p.data.employees, p.data.shifts);
    },

    async ver_horas_e_custo(input) {
      if (!isDate(input?.data)) return 'Data inválida.';
      const p = await loadPeriod(input.data);
      if (!p) return `Não há escala criada que contenha ${br(input.data)}.`;
      const sm = E.summary(p.ectx, p.grid);
      const showMoney = ctx.canSeeSalary;
      return [
        `Período de ${br(p.sch.start_date)}, ${p.data.weeks} semanas. Totais: ${E.fmtH(sm.totalHoras)} escaladas, ${E.fmtH(sm.totalExtras)} extras${showMoney ? `, extras a pagar ${money(sm.totalExtrasValor ?? 0)}` : ''}.`,
        ...sm.employees.map((x: any) =>
          [
            `- ${x.emp.name}: ${E.fmtH(x.total)} no período`,
            `por semana ${x.stats.map((s: any) => E.fmtH(s.hours)).join(', ')}`,
            `extras ${E.fmtH(x.extras)}`,
            `noturnas ${E.fmtH(x.nightMin / 60)}`,
            `banco ${E.fmtH(x.bancoInicial)} → ${E.fmtH(x.bancoFinal)}`,
            showMoney ? `salário ${x.salario != null ? money(x.salario) : 'não informado'}, extras a pagar ${x.extrasValor != null ? money(x.extrasValor) : '—'}` : null,
          ]
            .filter(Boolean)
            .join('; '),
        ),
      ].join('\n');
    },

    async listar_ausencias(input) {
      if (!isDate(input?.de) || !isDate(input?.ate)) return 'Datas inválidas.';
      const [abs, list] = await Promise.all([org('employee_absences', 'employee_id, day, reason').gte('day', input.de).lte('day', input.ate).order('day').limit(1000), employees(true)]);
      const names = new Map(list.map((e) => [e.id, e.name]));
      return rows(abs).map((a) => `- ${names.get(a.employee_id) ?? '?'}: ${br(a.day)}${a.reason ? ` (${a.reason})` : ''}`).join('\n') || 'Nenhuma ausência registrada no intervalo.';
    },

    async listar_usuarios() {
      const [members, invites] = await Promise.all([
        org('memberships', 'user_id, role, created_at'),
        org('invitations', 'email, role, expires_at, accepted_at').is('accepted_at', null), // o token do convite nunca é lido
      ]);
      const m = rows(members);
      const profs = m.length ? rows(await supabase.from('profiles').select('id, full_name, email').in('id', m.map((x) => x.user_id))) : [];
      const by = new Map(profs.map((p) => [p.id, p]));
      return [
        'Usuários:',
        ...m.map((x) => `- ${by.get(x.user_id)?.full_name ?? '?'} (${by.get(x.user_id)?.email ?? 'sem e-mail'}): ${roleName(x.role)}`),
        'Convites ainda não aceitos:',
        ...rows(invites).map((i) => `- ${i.email}: ${roleName(i.role)}, ${Date.parse(i.expires_at) < Date.now() ? 'EXPIRADO em' : 'vale até'} ${br(i.expires_at)}`),
      ].join('\n');
    },

    async ver_auditoria(input) {
      const limit = Math.min(50, Math.max(1, Number(input?.limite) || 20));
      // só quando, quem e o quê: os valores antigos e novos (que podem ter salário) não são enviados
      const log = rows(await org('audit_log', 'actor_id, action, table_name, created_at').order('created_at', { ascending: false }).limit(limit));
      const ids = [...new Set(log.map((l) => l.actor_id).filter(Boolean))];
      const profs = ids.length ? rows(await supabase.from('profiles').select('id, full_name').in('id', ids)) : [];
      const by = new Map(profs.map((p) => [p.id, p.full_name]));
      return log.map((l) => `- ${new Date(l.created_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}: ${by.get(l.actor_id) ?? 'sistema'} — ${l.action} em ${l.table_name}`).join('\n') || 'Nenhum registro.';
    },
  };

  return async function run(name: string, input: unknown): Promise<ToolOutput> {
    if (!allowed.has(name) || !handlers[name]) return { text: 'Ferramenta indisponível para este usuário.', isError: true };
    try {
      const text = await handlers[name](input);
      return { text: text.length > MAX_RESULT ? text.slice(0, MAX_RESULT) + '\n[...resultado cortado]' : text };
    } catch (err) {
      console.warn('[ai] ferramenta %s falhou:', name, err instanceof Error ? err.message : String(err));
      return { text: 'Não foi possível consultar esse dado agora.', isError: true };
    }
  };
}

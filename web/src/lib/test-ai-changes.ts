/* eslint-disable @typescript-eslint/no-explicit-any */
// npm run test:ai-changes — proposta, confirmação e desfazer (sem rede e sem custo).
import assert from 'node:assert';
import { createProposer, describeChanges } from './ai-changes';
import { confirmProposal, undoProposal } from './ai-apply';
import { fakeCtx, fakeData, fakeSupabase, ORG_A, ORG_B } from './test-fake-db';

const snapshot = (d: Record<string, any[]>) => {
  const rest = Object.fromEntries(Object.entries(d).filter(([k]) => k !== 'ai_changes'));
  return JSON.stringify(rest);
};

function setup(role: 'owner' | 'admin' | 'manager' | 'hr' = 'owner') {
  const data = fakeData();
  const ctx = fakeCtx(role);
  const { client } = fakeSupabase(data);
  const p = createProposer(ctx, client);
  const ids = { ana: data.employees[0].id, bruno: data.employees[1].id, carla: data.employees[2].id, other: data.employees[6].id, manha: data.shift_templates[0].id, tarde: data.shift_templates[1].id };
  const save = async (cells: any[] = []) => {
    const { data: r } = await client.from('ai_changes').insert({ organization_id: ORG_A, actor_id: ctx.userId, request: 'teste', summary: [], changes: structuredClone(p.changes), period_start: '2026-12-14' }).select('id').single();
    return { id: r.id as string, cells };
  };
  return { data, ctx, client, p, ids, save };
}

(async () => {
  // ---- quem pode propor o quê
  const tools = (r: any) => setup(r).p.defs.map((d) => d.name).join(',');
  assert.equal(tools('owner'), 'propor_funcionario,propor_remuneracao,propor_turno,propor_regras');
  assert.equal(tools('manager'), 'propor_funcionario');
  assert.equal(tools('hr'), 'propor_funcionario,propor_remuneracao');
  assert((await setup('manager').p.run('propor_regras', { maximo_dias_seguidos: 5 })).isError);
  console.log('OK ferramentas de proposta só para o papel certo');

  // ---- valores proibidos
  {
    const { p, ids, data } = setup();
    const before = snapshot(data);
    const bad: [string, any][] = [
      ['propor_regras', { maximo_horas_dia: 10 }],
      ['propor_regras', { maximo_dias_seguidos: 7 }],
      ['propor_regras', { descanso_minimo_horas: 9 }],
      ['propor_regras', { domingo_a_cada_semanas: 8 }],
      ['propor_regras', { adicional_hora_extra: 30 }],
      ['propor_turno', { turno_id: ids.manha, entrada: '08:00', saida: '21:00' }],
      ['propor_turno', { turno_id: ids.manha, intervalo_min: 15 }],
      ['propor_funcionario', { funcionario_id: ids.ana, nascimento: '2020-01-01' }],
      ['propor_funcionario', { funcionario_id: ids.ana, jornada_semanal: 60 }],
      ['propor_funcionario', { funcionario_id: ids.ana, folga_fixa: [0, 1, 2, 3, 4, 5, 6] }],
      ['propor_funcionario', { funcionario_id: ids.ana, turno_fixo_id: 'bbbbbbbb-2222-4222-8222-000000000001' }],
      ['propor_funcionario', { funcionario_id: ids.other, cargo: 'x' }],
      ['propor_remuneracao', { funcionario_id: ids.ana, salario: -1 }],
    ];
    for (const [name, input] of bad) assert((await p.run(name, input)).isError, `devia recusar ${name} ${JSON.stringify(input)}`);
    // campos fora da lista são ignorados
    await p.run('propor_funcionario', { funcionario_id: ids.ana, active: false, organization_id: ORG_B, user_id: 'x' });
    assert.equal(p.changes.length, 0);
    assert.equal(snapshot(data), before);
    console.log('OK valores fora da lei, de outra empresa e campos proibidos são recusados');
  }

  // ---- propor não grava; confirmar grava; desfazer volta exatamente ao que era
  {
    const { p, ids, data, ctx, client, save } = setup();
    const before = snapshot(data);
    for (const [name, input] of [
      ['propor_funcionario', { funcionario_id: ids.bruno, cargo: 'Gerente', folga_fixa: [6], turno_fixo_id: ids.tarde }],
      ['propor_remuneracao', { funcionario_id: ids.bruno, salario: 3200 }],
      ['propor_turno', { turno_id: ids.manha, entrada: '09:00', saida: '18:00' }],
      ['propor_regras', { maximo_dias_seguidos: 5, adicionar_feriados: ['2027-01-25'] }],
    ] as [string, any][]) assert(!(await p.run(name, input)).isError, name);
    await p.absence(ids.ana, 'Ana Souza', '2026-12-22', 'add', 'férias');
    await p.absence(ids.carla, 'Carla Dias', '2026-12-21', 'remove', null); // já existia: atestado
    assert.equal(snapshot(data), before, 'propor não pode gravar nada');
    const lines = describeChanges(p.changes, [{ id: ids.tarde, name: 'Tarde' }]).join('\n');
    for (const piece of ['cargo: Vendedor → Gerente', 'folga fixa: nenhuma → Sáb', 'turno fixo: nenhum → Tarde', 'entrada: 08:00 → 09:00', 'adicionar feriado: 25/01/2027', 'Ana Souza — não trabalha em 22/12 (férias)', 'Carla Dias — volta a poder']) assert(lines.includes(piece), piece + '\n' + lines);

    const { id } = await save();
    assert.deepEqual(await confirmProposal(ctx, client, id, []), { ok: true });
    assert.equal(data.employees[1].job_title, 'Gerente');
    assert.equal(data.shift_templates[0].start_time, '09:00');
    assert.equal(data.rule_sets[0].params.maxDiasSeguidos, 5);
    assert(data.rule_sets[0].params.feriados.includes('2027-01-25'));
    assert(data.employee_absences.some((a) => a.employee_id === ids.ana && a.reason === 'férias'));
    assert(!data.employee_absences.some((a) => a.employee_id === ids.carla));
    assert.equal(data.employee_compensation[1].monthly_salary, 3200);
    assert(!(await confirmProposal(ctx, client, id, [])).ok, 'não confirma duas vezes');

    const undone = await undoProposal(ctx, client, id, '2026-12-14');
    assert(undone.ok && undone.skipped.length === 0, JSON.stringify(undone));
    assert.equal(data.employees[1].job_title, 'Vendedor');
    assert.deepEqual(data.employees[1].fixed_days_off, []);
    assert.equal(data.employees[1].preferred_shift_id, null);
    assert.equal(data.shift_templates[0].start_time.slice(0, 5), '08:00');
    assert.equal(data.employee_compensation[1].monthly_salary, 1900);
    assert.equal(data.rule_sets[0].params.maxDiasSeguidos, 6);
    assert(!data.rule_sets[0].params.feriados.includes('2027-01-25'));
    assert.deepEqual(data.employee_absences.filter((a) => a.organization_id === ORG_A).map((a) => [a.employee_id, a.day, a.reason]), [[ids.carla, '2026-12-21', 'atestado']]);
    assert(!(await undoProposal(ctx, client, id, '2026-12-14')).ok, 'não desfaz duas vezes');
    console.log('OK propor não grava; confirmar grava; desfazer restaura; sem repetição');
  }

  // ---- dado mudou no meio, proposta vencida, outra pessoa
  {
    const { p, ids, data, ctx, client, save } = setup();
    await p.run('propor_funcionario', { funcionario_id: ids.ana, cargo: 'Gerente' });
    await p.run('propor_funcionario', { funcionario_id: ids.bruno, cargo: 'Líder' });
    const { id } = await save();
    assert(!(await confirmProposal({ ...ctx, userId: 'user-x' }, client, id, [])).ok, 'só quem pediu confirma');
    data.employees[1].job_title = 'Mudado por outra pessoa';
    const stale = await confirmProposal(ctx, client, id, []);
    assert(!stale.ok && /mudou/.test(stale.error));
    assert.equal(data.employees[0].job_title, 'Caixa', 'tudo ou nada');
    data.employees[1].job_title = 'Vendedor';
    data.ai_changes[0].created_at = new Date(Date.now() - 3_600_000).toISOString();
    assert(!(await confirmProposal(ctx, client, id, [])).ok, 'vencida');
    data.ai_changes[0].created_at = new Date().toISOString();
    assert((await confirmProposal(ctx, client, id, [])).ok);
    // alguém editou depois: desfazer não passa por cima
    data.employees[0].job_title = 'Supervisora';
    const u = await undoProposal(ctx, client, id, '2026-12-14');
    assert(u.ok && u.skipped.length === 1, JSON.stringify(u));
    assert.equal(data.employees[0].job_title, 'Supervisora');
    assert.equal(data.employees[1].job_title, 'Vendedor');
    console.log('OK conflitos, validade e autoria');
  }

  // ---- registro adulterado não grava campo proibido; papel é conferido na gravação
  {
    const { p, ids, data, ctx, client, save } = setup();
    await p.run('propor_funcionario', { funcionario_id: ids.ana, cargo: 'Gerente' });
    await p.run('propor_remuneracao', { funcionario_id: ids.ana, salario: 9000 });
    const { id } = await save();
    Object.assign(data.ai_changes[0].changes[0].to, { active: false, organization_id: ORG_B, user_id: 'intruso' });
    const asManager = fakeCtx('manager');
    const denied = await confirmProposal(asManager, client, id, []);
    assert(!denied.ok && /perfil/.test(denied.error), JSON.stringify(denied));
    assert.equal(data.employees[0].job_title, 'Caixa');
    assert((await confirmProposal(ctx, client, id, [])).ok);
    assert.equal(data.employees[0].active, true);
    assert.equal(data.employees[0].organization_id, ORG_A);
    assert.equal(data.employees[0].user_id, null);
    console.log('OK campos proibidos nunca são gravados; papel conferido ao gravar');
  }

  // ---- células da escala
  {
    const { data, ctx, client, ids, save } = setup();
    const cell = { id: ids.ana, date: '2026-12-15', from: ids.manha, to: 'F' };
    const a = await save();
    assert(!(await confirmProposal(ctx, client, a.id, [{ id: 'x', date: 'y' }])).ok, 'células inválidas');
    assert(!(await confirmProposal(ctx, client, a.id, [])).ok, 'nada para gravar');
    assert(!(await confirmProposal(fakeCtx('hr'), client, a.id, [cell])).ok, 'RH não muda escala');
    data.schedules[1].status = 'published';
    assert(!(await confirmProposal(ctx, client, a.id, [cell])).ok, 'publicada');
    data.schedules[1].status = 'draft';
    assert((await confirmProposal(ctx, client, a.id, [cell])).ok);
    const wrong = await undoProposal(ctx, client, a.id, '2027-01-11');
    assert(!wrong.ok && /Abra esse período/.test(wrong.error));
    const u = await undoProposal(ctx, client, a.id, '2026-12-14');
    assert(u.ok && u.cells.length === 1 && u.cells[0].from === ids.manha);
    console.log('OK escala: período certo, rascunho e permissão');
  }
  console.log('TUDO OK (alterações da ia)');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

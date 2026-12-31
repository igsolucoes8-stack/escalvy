/* eslint-disable @typescript-eslint/no-explicit-any */
// npm run test:ai-data — segurança das ferramentas de leitura da IA (sem rede e sem custo).
import assert from 'node:assert';
import { makeToolRunner, toolsFor } from './ai-data';
import { fakeCtx, fakeData, fakeSupabase, ORG_A, ORG_B } from './test-fake-db';

const SECRETS = /Zelia|Segredo|Concorrente|Secret|99\.999|motivo secreto|Recife|Feriado da|dono@b|TOKEN/i;

(async () => {
  const data = fakeData();
  const inputs: Record<string, any> = {
    listar_funcionarios: { incluir_inativos: true },
    ver_dados_pessoais: { funcionario_id: data.employees[0].id },
    ver_escala: { data: '2026-12-20' },
    ver_horas_e_custo: { data: '2026-11-20' },
    listar_ausencias: { de: '2026-12-01', ate: '2026-12-31' },
    ver_auditoria: { limite: 10 },
  };

  for (const role of ['owner', 'admin', 'manager', 'hr'] as const) {
    const ctx = fakeCtx(role);
    const { client, log } = fakeSupabase(data);
    const run = makeToolRunner(ctx, client);
    for (const t of toolsFor(ctx)) {
      const out = await run(t.name, inputs[t.name] ?? {});
      assert(!out.isError, `${role}/${t.name}: ${out.text}`);
      assert(!SECRETS.test(out.text), `${role}/${t.name} vazou dado de outra empresa ou segredo:\n${out.text.slice(0, 400)}`);
    }
    // toda consulta filtra pela empresa ativa (profiles: só ids vindos de consultas já filtradas)
    for (const q of log) {
      const scoped =
        q.filters.includes(`eq:organization_id=${ORG_A}`) ||
        (q.table === 'organizations' && q.filters.includes(`eq:id=${ORG_A}`)) ||
        (q.table === 'holidays' && q.filters.some((f) => f === `or:organization_id.is.null,organization_id.eq.${ORG_A}`)) ||
        (q.table === 'profiles' && q.filters.some((f) => f.startsWith('in:id=') && !f.includes('user-b')));
      assert(scoped, `consulta sem filtro de empresa: ${q.table} ${JSON.stringify(q.filters)}`);
      assert(!/token|password|old_data|new_data/.test(q.columns), `coluna sensível consultada: ${q.table}.${q.columns}`);
    }
  }
  console.log('OK todos os papéis: nada de outra empresa, toda consulta filtrada, nenhum token nem valor de auditoria');

  // salário: só quem pode
  const manager = fakeCtx('manager');
  assert(!toolsFor(manager).some((t) => t.name === 'ver_remuneracao' || t.name === 'listar_usuarios' || t.name === 'ver_auditoria'));
  const m = makeToolRunner(manager, fakeSupabase(data).client);
  assert((await m('ver_remuneracao', {})).isError, 'gerente não roda a ferramenta de salário nem se o modelo pedir');
  assert((await m('listar_usuarios', {})).isError);
  const horas = await m('ver_horas_e_custo', { data: '2026-11-20' });
  assert(!/R\$|sal[áa]rio/i.test(horas.text), 'gerente não vê dinheiro nas horas:\n' + horas.text);
  const owner = makeToolRunner(fakeCtx('owner'), fakeSupabase(data).client);
  assert(/R\$/.test((await owner('ver_remuneracao', {})).text));
  console.log('OK salário e usuários: só para quem tem o papel');

  // papéis em português e convite vencido marcado pelo sistema (a IA não calcula)
  const users = (await owner('listar_usuarios', {})).text;
  assert(/novo@a\.com: Gerente, vale até/.test(users) && /velho@a\.com: [^,]+, EXPIRADO em/.test(users), users);
  assert(!/: (owner|admin|manager|hr|employee)\b/.test(users), users);
  console.log('OK usuários: papéis em português e convite vencido marcado');

  // id de funcionário de outra empresa não abre dados
  const alheio = await owner('ver_dados_pessoais', { funcionario_id: data.employees[6].id });
  assert(/não encontrado/.test(alheio.text), alheio.text);
  assert(/inválido/i.test((await owner('ver_dados_pessoais', { funcionario_id: "1' or '1'='1" })).text));
  assert(/inválida/i.test((await owner('ver_escala', { data: 'ontem' })).text));
  assert((await owner('apagar_funcionario', { id: 'x' })).isError, 'não existe ferramenta de escrita');
  // usuário de outra empresa só vê a dele
  const b = makeToolRunner(fakeCtx('owner', ORG_B), fakeSupabase(data).client);
  assert(!/Ana Souza|Bruno|Loja Exemplo/.test((await b('listar_funcionarios', { incluir_inativos: true })).text));
  console.log('OK ids de outra empresa, entradas inválidas e ferramentas inexistentes são recusados');
  console.log('TUDO OK (ia)');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

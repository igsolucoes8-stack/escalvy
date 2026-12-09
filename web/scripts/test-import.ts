// Testes do leitor de planilhas de funcionários. Rodar: npm run test:import
import { buildPreview, cleanImportRow, parseDays, parseDate, parseDelimited, parseNumber, templateCsv } from '../src/lib/import-employees';

let falhas = 0;
function ok(cond: boolean, nome: string, extra?: unknown) {
  if (cond) console.log('OK ', nome);
  else {
    falhas++;
    console.log('ERRO', nome, extra !== undefined ? JSON.stringify(extra) : '');
  }
}

const shifts = [
  { id: 'a0000000-0000-4000-8000-000000000001', name: 'Manhã' },
  { id: 'a0000000-0000-4000-8000-000000000002', name: 'Tarde' },
  { id: 'a0000000-0000-4000-8000-000000000003', name: 'Noite' },
];
const hoje = new Date('2026-12-09T12:00:00Z');
const prev = (txt: string, existentes: string[] = []) => buildPreview(parseDelimited(txt), shifts, existentes, hoje);

// 1. delimitadores
ok(parseDelimited('a;b;c\n1;2;3').length === 2 && parseDelimited('a;b;c\n1;2;3')[0].length === 3, 'CSV com ponto e vírgula');
ok(parseDelimited('a,b\n1,2')[1][1] === '2', 'CSV com vírgula');
ok(parseDelimited('Nome\tFunção\nAna\tCaixa')[1][1] === 'Caixa', 'colado do Excel (tabulação)');
ok(parseDelimited('"Silva, João";Caixa')[0][0] === 'Silva, João', 'aspas protegem o separador');
ok(parseDelimited('﻿Nome;Função\r\nAna;Caixa\r\n').length === 2, 'BOM e quebra de linha do Windows');
ok(parseDelimited('Ana\n\n\nBruno\n').length === 2, 'linhas vazias ignoradas');

// 2. valores
ok(JSON.stringify(parseDays('Sábado e domingo')) === '[0,6]', 'folga: sábado e domingo');
ok(JSON.stringify(parseDays('seg, qua, sex')) === '[1,3,5]', 'folga: abreviações');
ok(JSON.stringify(parseDays('terça-feira')) === '[2]', 'folga: terça-feira');
ok(JSON.stringify(parseDays('fim de semana')) === '[0,6]', 'folga: fim de semana');
ok(parseDays('abacaxi') === null, 'folga inválida retorna nulo');
ok(parseDate('12/03/1995', hoje) === '1995-03-12', 'data dd/mm/aaaa');
ok(parseDate('1995-03-12', hoje) === '1995-03-12', 'data ISO');
ok(parseDate('31/02/1995', hoje) === null, 'data inexistente');
ok(parseDate('12/03/2030', hoje) === null, 'data no futuro');
ok(parseDate('12/03/1850', hoje) === null, 'data absurda');
ok(parseDate('12/03/95', hoje) === '1995-03-12', 'ano com 2 dígitos');
ok(parseNumber('R$ 1.234,56') === 1234.56, 'dinheiro brasileiro');
ok(parseNumber('1234.56') === 1234.56, 'número com ponto');
ok(parseNumber('44h') === 44, 'horas com h');
ok(parseNumber('abc') === null, 'número inválido');

// 3. planilha completa com cabeçalho em ordem diferente e acentos
const p1 = prev(
  'Colaborador;Cargo;Turno;Folga;Sexo;Nascimento;Aprendiz;Jornada;Salário;E-mail\n' +
    'Ana Souza;Caixa;manhã;domingo;Feminino;12/03/1995;Não;44;1.800,00;ana@empresa.com\n' +
    'Carla Dias;Atendente;Noite;;F;20/08/2008;Sim;30;;\n',
);
ok(p1.hasHeader && p1.rows.length === 2, 'cabeçalho reconhecido, 2 linhas', p1.rows.length);
const ana = p1.rows[0].row;
ok(ana?.name === 'Ana Souza' && ana.sex === 'F' && ana.preferred_shift_id === shifts[0].id, 'Ana: nome, sexo e turno (sem acento/maiúscula)', ana);
ok(JSON.stringify(ana?.fixed_days_off) === '[0]' && ana?.birth_date === '1995-03-12' && ana?.monthly_salary === 1800 && ana?.contract_weekly_hours === 44, 'Ana: folga, nascimento, salário, jornada', ana);
ok(p1.rows[1].row?.is_apprentice === true && p1.rows[1].row?.preferred_shift_id === shifts[2].id, 'Carla: aprendiz e turno noite');

// 4. sem cabeçalho (só nomes / nome e função)
const p2 = prev('Ana Souza, Caixa\nBruno Lima, Vendedor\nCarla Dias');
ok(!p2.hasHeader && p2.rows.length === 3 && p2.rows[0].row?.job_title === 'Caixa' && p2.rows[2].row?.name === 'Carla Dias', 'sem cabeçalho: nome e função', p2.rows.map((r) => r.row?.name));
const p2b = prev('Ana Souza\nBruno Lima');
ok(p2b.rows.length === 2 && p2b.rows[0].row?.name === 'Ana Souza', 'só uma coluna de nomes');

// 5. erros e avisos não derrubam a linha
const p3 = prev('Nome;Turno;Nascimento;Jornada;Sexo;E-mail;Folga\nDiego;Madrugada;99/99/2000;80;X;nao-e-email;xyz\n;Manhã;;;;;\n');
ok(p3.rows[0].row?.name === 'Diego' && p3.rows[0].warnings.length === 6, 'Diego entra com 6 avisos', p3.rows[0].warnings);
ok(p3.rows[0].row?.preferred_shift_id === null && p3.rows[0].row?.contract_weekly_hours === null && p3.rows[0].row?.birth_date === null, 'campos inválidos ficam em branco');
ok(p3.rows[1].row === null && p3.rows[1].error === 'Sem nome', 'linha sem nome é ignorada');

// 6. duplicados (no banco e dentro da própria planilha)
const p4 = prev('Nome\nAna Souza\nBRUNO lima\nana souza\nÁna Souza', ['Bruno Lima']);
ok(p4.rows[0].duplicate === false && p4.rows[1].duplicate === true && p4.rows[2].duplicate === true && p4.rows[3].duplicate === true, 'duplicados no banco e na planilha (sem diferenciar acento/maiúscula)', p4.rows.map((r) => r.duplicate));

// 7. limite
const muitas = 'Nome\n' + Array.from({ length: 520 }, (_, i) => `Pessoa ${i}`).join('\n');
const p5 = prev(muitas);
ok(p5.rows.length === 500 && p5.truncated, 'limite de 500 linhas');

// 8. servidor nunca confia no navegador
const ids = new Set(shifts.map((s) => s.id));
ok(cleanImportRow({ name: 'X', sex: 'Z', contract_weekly_hours: 99, preferred_shift_id: 'outra-empresa', fixed_days_off: [9, 1, 1, 'a'], monthly_salary: -5, email: 'ruim' }, ids)?.sex === null, 'servidor descarta sexo inválido');
const c = cleanImportRow({ name: 'X', sex: 'Z', contract_weekly_hours: 99, preferred_shift_id: 'outra-empresa', fixed_days_off: [9, 1, 1, 'a'], monthly_salary: -5, email: 'ruim', is_apprentice: 'sim' }, ids);
ok(c?.contract_weekly_hours === null && c?.preferred_shift_id === null && JSON.stringify(c?.fixed_days_off) === '[1]' && c?.monthly_salary === null && c?.email === null && c?.is_apprentice === false, 'servidor limpa jornada, turno de outra empresa, folgas, salário, e-mail e aprendiz', c);
ok(cleanImportRow({ name: '   ' }, ids) === null && cleanImportRow(null, ids) === null && cleanImportRow('x', ids) === null, 'servidor rejeita linha sem nome ou lixo');
ok(cleanImportRow({ name: 'A'.repeat(300) }, ids)?.name.length === 120, 'nome cortado em 120');

// 9. modelo baixado volta a ser lido sem erro
const modelo = templateCsv(['Manhã', 'Tarde'], true);
const p6 = buildPreview(parseDelimited(modelo), [{ id: shifts[0].id, name: 'Manhã' }, { id: shifts[1].id, name: 'Tarde' }], [], hoje);
ok(p6.rows.length === 3 && p6.rows.every((r) => r.row && r.warnings.length === 0), 'o próprio modelo é lido sem nenhum aviso', p6.rows.map((r) => r.warnings));
ok(p6.rows[1].row?.fixed_days_off.length === 2 && p6.rows[2].row?.is_apprentice === true && p6.rows[0].row?.monthly_salary === 1800, 'modelo: folga dupla, aprendiz, salário');

console.log(falhas === 0 ? '\nTUDO OK (import)' : `\n${falhas} FALHA(S)`);
process.exit(falhas === 0 ? 0 : 1);

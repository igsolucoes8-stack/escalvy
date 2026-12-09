// node src/engine/test-nl.js — testa o leitor local de pedidos em texto
const NL = require('./nl.js');
const assert = require('assert');

const emps = [
  { id: 'e1', name: 'Ana Souza' }, { id: 'e2', name: 'Bruno Lima' }, { id: 'e3', name: 'Carla Dias' },
  { id: 'e4', name: 'Diego Alves' }, { id: 'e5', name: 'João Pedro Nunes' },
];
const shifts = [{ id: 'm', name: 'Manhã' }, { id: 't', name: 'Tarde' }, { id: 'i', name: 'Intermediário' }];
const p = t => NL.parseRequest(t, emps, shifts);

// folga fixa
let r = p('Ana folga sábado');
assert.deepStrictEqual(r.acts, [{ id: 'e1', kind: 'days', days: [6] }]);
r = p('Bruno folga sábado e domingo; Ana só de tarde');
assert.deepStrictEqual(r.acts, [{ id: 'e2', kind: 'days', days: [0, 6] }, { id: 'e1', kind: 'turno', value: 't' }]);
r = p('Carla não trabalha domingo');
assert.deepStrictEqual(r.acts, [{ id: 'e3', kind: 'days', days: [0] }]);
// fim de semana, acentos e maiúsculas
r = p('DIEGO TERÇA-FEIRA FOLGA');
assert.deepStrictEqual(r.acts, [{ id: 'e4', kind: 'days', days: [2] }]);
r = p('Bruno quer folgar no fim de semana');
assert.deepStrictEqual(r.acts, [{ id: 'e2', kind: 'days', days: [0, 6] }]);
// turno
r = p('Diego só de manhã');
assert.deepStrictEqual(r.acts, [{ id: 'e4', kind: 'turno', value: 'm' }]);
r = p('João Pedro sempre no intermediário');
assert.deepStrictEqual(r.acts, [{ id: 'e5', kind: 'turno', value: 'i' }]);
// remover
r = p('Ana sem restrição');
assert.deepStrictEqual(r.acts, [{ id: 'e1', kind: 'reset' }]);
r = p('tirar folga de sábado da Carla');
assert.deepStrictEqual(r.acts, [{ id: 'e3', kind: 'rmdays', days: [6] }]);
// não entendeu
r = p('Fulano folga segunda');
assert.strictEqual(r.acts.length, 0); assert.strictEqual(r.unknown.length, 1);
r = p('Ana gosta de café');
assert.strictEqual(r.acts.length, 0); assert.strictEqual(r.unknown.length, 1);
// nome parcial não confunde ("Ana" não casa com "Diana")
const r2 = NL.parseRequest('Diana folga sexta', [{ id: 'a', name: 'Ana Souza' }], shifts);
assert.strictEqual(r2.acts.length, 0);

// duas pessoas com o mesmo primeiro nome: nunca aplica à pessoa errada
const dup = [{ id: 'a1', name: 'Ana Souza' }, { id: 'a2', name: 'Ana Lima' }, { id: 'd1', name: 'Diego Alves' }];
let rd = NL.parseRequest('Ana folga sábado', dup, shifts);
assert.strictEqual(rd.acts.length, 0, 'ambíguo: não aplica a ninguém');
assert(/Ana Souza, Ana Lima/.test(rd.unknown[0]) && /nome completo/.test(rd.unknown[0]), 'explica quem são e pede o nome completo');
rd = NL.parseRequest('Ana Lima folga sábado', dup, shifts);
assert.deepStrictEqual(rd.acts.map(a => a.id), ['a2'], 'nome completo resolve');
rd = NL.parseRequest('Ana Souza folga domingo', dup, shifts);
assert.deepStrictEqual(rd.acts.map(a => a.id), ['a1'], 'nome completo resolve (outra Ana)');
rd = NL.parseRequest('Diego e Ana Lima folgam sábado', dup, shifts);
assert.deepStrictEqual(rd.acts.map(a => a.id).sort(), ['a2', 'd1'], 'mistura nome completo e primeiro nome único');
rd = NL.parseRequest('Diego e Ana folgam sábado', dup, shifts);
assert.deepStrictEqual(rd.acts.map(a => a.id), ['d1'], 'aplica ao Diego e avisa sobre a Ana ambígua');
assert.strictEqual(rd.unknown.length, 1);
rd = NL.parseRequest('Lima folga sábado', dup, shifts);
assert.strictEqual(rd.acts.length, 0);

// aplicar
let st =NL.applyToEmployee({ folgaFixa: [0], turno: '' }, [{ id: 'e1', kind: 'days', days: [6] }, { id: 'e1', kind: 'turno', value: 't' }]);
assert.deepStrictEqual(st, { folgaFixa: [0, 6], turno: 't' });
st = NL.applyToEmployee(st, [{ id: 'e1', kind: 'rmdays', days: [0] }]);
assert.deepStrictEqual(st, { folgaFixa: [6], turno: 't' });
st = NL.applyToEmployee(st, [{ id: 'e1', kind: 'reset' }]);
assert.deepStrictEqual(st, { folgaFixa: [], turno: '' });

// descrição
assert.strictEqual(NL.describe({ id: 'e1', kind: 'days', days: [6, 0] }, 'Ana Souza', shifts), 'Ana: folga fixa sábado e domingo');
assert.strictEqual(NL.describe({ id: 'e1', kind: 'turno', value: 't' }, 'Ana Souza', shifts), 'Ana: só no turno Tarde');

console.log('OK pedidos em texto: folga, turno, fim de semana, remover, não entendi, aplicar');
console.log('TUDO OK (nl)');

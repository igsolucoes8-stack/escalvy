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

// aplicar
let st = NL.applyToEmployee({ folgaFixa: [0], turno: '' }, [{ id: 'e1', kind: 'days', days: [6] }, { id: 'e1', kind: 'turno', value: 't' }]);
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

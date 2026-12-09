/* Leitor local de pedidos em texto ("Ana folga sábado", "Diego só de tarde").
 * Funciona sem internet e sem chave de IA. Quando há ANTHROPIC_API_KEY, o servidor usa o Claude
 * para frases livres e cai neste leitor se a IA falhar ou recusar.
 *
 * Ações geradas (todas apontam para um funcionário pelo id):
 *   { id, kind: 'days',   days: [0..6] }   folga fixa nesses dias da semana (0 = domingo)
 *   { id, kind: 'rmdays', days: [0..6] }   remove a folga fixa desses dias
 *   { id, kind: 'turno',  value: shiftId | '' }  turno fixo ('' = qualquer)
 *   { id, kind: 'reset' }                  tira todas as restrições
 */
(function (root) {
  'use strict';

  const DIAS = [['domingo', 0], ['segunda', 1], ['terca', 2], ['quarta', 3], ['quinta', 4], ['sexta', 5], ['sabado', 6]];
  const DOW_LONG = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

  const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const esc = s => s.replace(/[^a-z0-9 ]/g, '');

  // Quem a frase cita: nome completo, ou o primeiro nome. Se vários têm o mesmo primeiro nome, só aceita
  // quando outro pedaço do nome aparece na frase ("Ana Silva"); do contrário devolve o grupo como ambíguo.
  function matchEmployees(cl, employees) {
    const emps = [], ambiguous = [], used = {};
    employees.forEach(function (e) {
      const n = norm(e.name).trim();
      if (n && cl.indexOf(n) >= 0) { emps.push(e); used[e.id] = 1; }
    });
    const groups = {};
    employees.forEach(function (e) {
      const first = esc(norm(e.name).trim().split(/\s+/)[0]);
      if (first && new RegExp('\\b' + first + '\\b').test(cl)) (groups[first] = groups[first] || []).push(e);
    });
    Object.keys(groups).forEach(function (k) {
      const g = groups[k];
      if (g.some(e => used[e.id])) return; // já resolvido pelo nome completo
      if (g.length === 1) { emps.push(g[0]); return; }
      const narrowed = g.filter(function (e) {
        return norm(e.name).trim().split(/\s+/).slice(1).some(t => esc(t).length > 1 && new RegExp('\\b' + esc(t) + '\\b').test(cl));
      });
      if (narrowed.length === 1) emps.push(narrowed[0]);
      else ambiguous.push(g);
    });
    return { emps: emps, ambiguous: ambiguous };
  }

  // employees: [{id, name}]   shifts: [{id, name}]
  function parseRequest(text, employees, shifts) {
    const acts = [], unknown = [];
    norm(text).split(/[;\n.]+/).map(s => s.trim()).filter(Boolean).forEach(function (cl) {
      const found = matchEmployees(cl, employees);
      const emps = found.emps;
      if (found.ambiguous.length) {
        // nunca aplica o pedido à pessoa errada: pede o nome completo
        found.ambiguous.forEach(function (g) {
          unknown.push(cl + ' (há ' + g.length + ' pessoas com esse nome: ' + g.map(e => e.name).join(', ') + '; escreva o nome completo)');
        });
      }
      if (!emps.length) { if (!found.ambiguous.length) unknown.push(cl); return; }

      const days = [];
      DIAS.forEach(function (p) { if (new RegExp('\\b' + p[0]).test(cl) && days.indexOf(p[1]) < 0) days.push(p[1]); });
      if (/(fim|fins|final|finais) de semana/.test(cl)) [6, 0].forEach(d => { if (days.indexOf(d) < 0) days.push(d); });
      days.sort((a, b) => a - b);

      const sh = shifts.find(s => { const n = esc(norm(s.name)).trim(); return n && new RegExp('\\b' + n).test(cl); });
      const clear = /(sem restricao|volta ao normal|remov|tira|tirar|limpar|libera|qualquer turno|qualquer horario)/.test(cl);
      const off = /(folg|nao trabalh|nao pode|nao vem|descans|livre)/.test(cl);
      const only = /(so de|somente|apenas|sempre|prefer|fixo|turno)/.test(cl);

      let done = false;
      emps.forEach(function (e) {
        if (clear) {
          if (days.length) acts.push({ id: e.id, kind: 'rmdays', days: days.slice() });
          else if (sh) acts.push({ id: e.id, kind: 'turno', value: '' });
          else acts.push({ id: e.id, kind: 'reset' });
          done = true;
        } else {
          if (days.length && off) { acts.push({ id: e.id, kind: 'days', days: days.slice() }); done = true; }
          if (sh && (only || !days.length)) { acts.push({ id: e.id, kind: 'turno', value: sh.id }); done = true; }
        }
      });
      if (!done) unknown.push(cl);
    });
    return { acts: acts, unknown: unknown };
  }

  // Aplica as ações sobre o estado atual de UM funcionário ({folgaFixa: number[], turno: string}).
  function applyToEmployee(current, acts) {
    let days = (current.folgaFixa || []).slice();
    let turno = current.turno || '';
    acts.forEach(function (a) {
      if (a.kind === 'days') a.days.forEach(d => { if (days.indexOf(d) < 0) days.push(d); });
      else if (a.kind === 'rmdays') days = days.filter(d => a.days.indexOf(d) < 0);
      else if (a.kind === 'turno') turno = a.value;
      else if (a.kind === 'reset') { days = []; turno = ''; }
    });
    return { folgaFixa: days.sort((x, y) => x - y), turno: turno };
  }

  // Frase curta para mostrar ao usuário.
  function describe(act, empName, shifts) {
    const first = empName.split(' ')[0];
    const dl = d => d.map(x => DOW_LONG[x]).join(' e ');
    if (act.kind === 'days') return first + ': folga fixa ' + dl(act.days);
    if (act.kind === 'rmdays') return first + ': sem folga fixa ' + dl(act.days);
    if (act.kind === 'turno') {
      const s = shifts.find(x => x.id === act.value);
      return first + (s ? ': só no turno ' + s.name : ': sem turno fixo');
    }
    return first + ': sem restrições';
  }

  const NL = { parseRequest: parseRequest, applyToEmployee: applyToEmployee, describe: describe };
  if (typeof module !== 'undefined' && module.exports) module.exports = NL;
  root.NL = NL;
})(typeof window !== 'undefined' ? window : globalThis);

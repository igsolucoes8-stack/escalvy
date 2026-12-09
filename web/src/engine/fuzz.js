// node fuzz.js [casos] [semente]  — teste aleatório em massa do gerador de escalas.
// Gera equipes, turnos e regras aleatórios e confere: a escala gerada NUNCA pode ter erro de regra.
// Falta de cobertura (aviso) só é aceita quando a equipe não comporta a demanda pedida.
const E = require('./engine.js');

const CASES = +process.argv[2] || 40;
const SEED0 = +process.argv[3] || 1;

function rng(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const pad = n => String(n).padStart(2, '0');

function makeCase(seed) {
  const r = rng(seed * 2654435761);
  const ri = (a, b) => a + Math.floor(r() * (b - a + 1));
  const pick = arr => arr[Math.floor(r() * arr.length)];
  const chance = p => r() < p;

  // início numa segunda-feira entre nov/2026 e jan/2028 (cobre as viradas de 16/12/2026 e 16/12/2027)
  let start = E.addDays('2026-11-02', ri(0, 440));
  while (E.dowOf(start) !== 1) start = E.addDays(start, 1);
  const weeks = chance(0.8) ? 4 : ri(1, 6);

  const nShifts = ri(1, 5);
  const shifts = [];
  for (let i = 0; i < nShifts; i++) {
    const night = chance(0.15);
    const startH = night ? ri(20, 23) : ri(5, 14);
    const lenGross = night ? ri(7, 9) : pick([4, 5, 6, 7, 8, 9, 9, 9, 10]);
    const endH = (startH + lenGross) % 24;
    const net = lenGross - (lenGross > 6 ? 1 : 0);
    shifts.push({
      id: 's' + i, name: 'T' + i, start: pad(startH) + ':' + pick(['00', '00', '30']),
      end: pad(endH) + ':00', brk: lenGross > 6 ? 60 : (lenGross > 4 ? 15 : 0), min: 0, _net: net
    });
  }

  const n = pick([2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40]);
  const employees = [];
  for (let i = 0; i < n; i++) {
    const nf = chance(0.45) ? 0 : chance(0.75) ? 1 : chance(0.8) ? 2 : 3;
    const fx = [];
    while (fx.length < nf) { const d = ri(0, 6); if (fx.indexOf(d) < 0) fx.push(d); }
    const e = {
      id: 'e' + i, name: 'Pessoa ' + i, role: pick(['Caixa', 'Vendedor', 'Gerente']), turno: chance(0.4) ? pick(shifts).id : '',
      folgaFixa: fx, salario: 1800, sexo: pick(['F', 'M', 'F', 'M', '']),
      domingoQuinzenal: chance(0.05)
    };
    if (chance(0.06)) { e.nascimento = E.addDays(start, -365 * ri(15, 17) - ri(0, 300)); }
    else if (chance(0.5)) { e.nascimento = E.addDays(start, -365 * ri(19, 55)); }
    if (chance(0.06)) { e.aprendiz = true; e.aprendizFundamental = chance(0.4); if (!e.nascimento) e.nascimento = E.addDays(start, -365 * ri(14, 22)); }
    if (chance(0.15)) e.horasContrato = pick([20, 24, 30, 36]);
    employees.push(e);
  }

  // demanda: sorteia mínimos por turno; "viável" se a equipe comporta (5 dias de trabalho por pessoa, folga de 2)
  const wantMin = chance(0.75);
  if (wantMin) shifts.forEach(s => { s.min = chance(0.7) ? ri(1, 3) : 0; });
  const totalMin = shifts.reduce((a, s) => a + s.min, 0);
  const capacity = n * 5 / 7; // pessoas-dia por dia, no melhor caso
  const viable = totalMin <= capacity * 0.8;

  const rules = {
    atividade: pick(['comercio', 'comercio', 'servicos', 'industria', 'autorizada']),
    cctFeriados: chance(0.4), vigenciaConfirmada: chance(0.5), domingoACada: pick([3, 3, 0, 2]),
    aplicarArt386: chance(0.7), intervaloReduzido: chance(0.2), compensacaoValida: chance(0.1),
    liminar8h24: chance(0.8), permitirExtras: chance(0.1), flexibilizacao: chance(0.05),
    feriados: Array.from({ length: ri(0, 3) }, () => E.addDays(start, ri(0, weeks * 7 - 1)))
  };
  return { cfg: { start, weeks, rules, shifts: shifts.map(s => { const c = Object.assign({}, s); delete c._net; return c; }), employees }, viable, n, totalMin };
}

module.exports = { makeCase };
if (require.main !== module) return; // importado por outro script: não roda a bateria

// node fuzz.js ia [casos] [semente]  — pedidos à IA aleatórios (folga fixa / turno fixo, inclusive absurdos)
// sobre uma escala pronta; usa a mesma rotina do app (E.applyPreferences). A escala NUNCA pode ficar com erro de regra.
if (process.argv[2] === 'ia') {
  (async () => {
    const N = +process.argv[3] || 30, S0 = +process.argv[4] || 1;
    let tot = 0, bad = [], pedidos = 0, semMudar = 0, nEdits = 0, aplicados = 0;
    for (let k = 0; k < N; k++) {
      const seed = S0 + k, c = makeCase(seed), ctx = E.makeCtx(c.cfg);
      if (!ctx.shifts.some(s => s.netH <= 8.4 + 1e-9 && s.brk >= s.needBrk)) continue;
      const g = await E.generate(ctx, E.buildRows(ctx, {}), { seed });
      let rows = g.rows, emps = c.cfg.employees;
      const r = rng(seed * 13 + 5);
      // 3 rodadas de pedidos seguidos, cada uma com 1 a 4 pessoas alteradas
      for (let round = 0; round < 3; round++) {
        const nPed = 1 + Math.floor(r() * 4);
        emps = emps.map(e => Object.assign({}, e));
        for (let i = 0; i < nPed; i++) {
          const e = emps[Math.floor(r() * emps.length)]; pedidos++;
          const q = r();
          if (q < 0.35) e.folgaFixa = [Math.floor(r() * 7)];
          else if (q < 0.55) e.folgaFixa = [6, 0];
          else if (q < 0.7) e.folgaFixa = [0, 1, 2, 3, 4, 5, 6].filter(() => r() < 0.8); // absurdo: quase todos os dias
          else if (q < 0.85) e.turno = c.cfg.shifts[Math.floor(r() * c.cfg.shifts.length)].id;
          else if (q < 0.93) { // ausência em datas soltas ou em intervalo (férias)
            const d0 = Math.floor(r() * c.cfg.weeks * 7), len = r() < 0.5 ? 1 : 1 + Math.floor(r() * 10);
            e.indisponivel = (e.indisponivel || []).concat(Array.from({ length: len }, (_, j) => E.addDays(c.cfg.start, d0 + j)));
          }
          else { e.folgaFixa = []; e.turno = ''; e.indisponivel = []; }
        }
        // ajustes pontuais aleatórios (turno ou folga numa data), inclusive absurdos
        const edits = [];
        if (r() < 0.6) for (let i = 0, m = 1 + Math.floor(r() * 3); i < m; i++) {
          edits.push({ empId: emps[Math.floor(r() * emps.length)].id, date: E.addDays(c.cfg.start, Math.floor(r() * c.cfg.weeks * 7)), code: r() < 0.4 ? 'F' : c.cfg.shifts[Math.floor(r() * c.cfg.shifts.length)].id });
        }
        const ctx2 = E.makeCtx(Object.assign({}, c.cfg, { employees: emps }));
        const before = E.evaluate(ctx2, rows, true);
        const out = await E.applyPreferences(ctx2, rows, { edits });
        const full = E.evaluate(ctx2, out.rows);
        tot++; nEdits += edits.length; aplicados += out.applied.length;
        if (!out.changed) semMudar++;
        // ausência é sagrada: ninguém trabalha em dia bloqueado
        const ausTrab = full.violations.filter(v => v.type === 'indisponivel');
        // ajuste aceito tem de estar na escala
        const sumiu = out.applied.filter(ed => (out.rows[ed.empId][ed.idx] || null) !== ed.code);
        if (ausTrab.length || sumiu.length) { bad.push({ seed, round, errs: ausTrab.length ? ['indisponivel'] : ['ajuste_sumiu'], before: before.errors }); break; }
        if (full.errors > 0) { bad.push({ seed, round, errs: full.violations.filter(v => v.sev === 'erro').map(v => v.type), before: before.errors }); break; }
        rows = out.rows;
      }
      process.stdout.write(bad.length && bad[bad.length - 1].seed === seed ? 'E' : '.');
    }
    console.log('\nIA: ' + tot + ' rodadas, ' + pedidos + ' pedidos, ' + nEdits + ' ajustes pontuais (' + aplicados + ' aceitos), ' + bad.length + ' com erro, ' + semMudar + ' mantiveram a escala anterior');
    bad.forEach(b => console.log('  seed ' + b.seed + ' rodada ' + b.round + ' ' + JSON.stringify(b.errs.reduce((a, t) => (a[t] = (a[t] || 0) + 1, a), {})) + ' (antes: ' + b.before + ')'));
    process.exit(bad.length ? 1 : 0);
  })();
} else
// node fuzz.js corr [casos] [semente]  — edições manuais aleatórias + botão "Corrigir" (como o app faz)
if (process.argv[2] === 'corr') {
  (async () => {
    const N = +process.argv[3] || 30, S0 = +process.argv[4] || 1;
    let ok = 0, tot = 0, stillBad = [];
    for (let k = 0; k < N; k++) {
      const seed = S0 + k, c = makeCase(seed), ctx = E.makeCtx(c.cfg);
      if (!ctx.shifts.some(s => s.netH <= 8.4 + 1e-9 && s.brk >= s.needBrk)) continue;
      const g = await E.generate(ctx, E.buildRows(ctx, {}), { seed });
      const r = rng(seed * 7 + 1), rows = E.cloneRows(g.rows);
      // 6 a 25 edições manuais: troca o turno ou vira folga, em qualquer pessoa/dia
      const edits = 6 + Math.floor(r() * 20);
      for (let i = 0; i < edits; i++) {
        const e = ctx.employees[Math.floor(r() * ctx.employees.length)], d = E.PAD + Math.floor(r() * ctx.N);
        rows[e.id][d] = r() < 0.4 ? 'F' : ctx.shifts[Math.floor(r() * ctx.shifts.length)].id;
      }
      let best = { rows, ev: E.evaluate(ctx, rows, true) };
      const score = ev => ev.errors * 1000 + ev.warnings * 100;
      for (let t = 0; t < 3 && best.ev.errors > 0; t++) {
        const o = await E.optimize(ctx, best.rows, { penalty: 20, iterations: 12000, T0: 10, seed: seed + t });
        const ev = E.evaluate(ctx, o.rows, true);
        if (score(ev) < score(best.ev)) best = { rows: o.rows, ev };
      }
      tot++;
      const full = E.evaluate(ctx, best.rows);
      // regra que o app aplica: menor/aprendiz sempre em turno permitido mesmo após edição manual => a correção deve resolver
      if (full.errors === 0) ok++; else stillBad.push({ seed, errs: full.violations.filter(v => v.sev === 'erro').map(v => v.type) });
      process.stdout.write(full.errors ? 'E' : '.');
    }
    console.log('\ncorreção: ' + ok + '/' + tot + ' sem erro depois de Corrigir');
    stillBad.forEach(b => console.log('  seed ' + b.seed + ' ' + JSON.stringify(b.errs.reduce((a, t) => (a[t] = (a[t] || 0) + 1, a), {}))));
    process.exit(stillBad.length ? 1 : 0);
  })();
} else
// node fuzz.js ver <seed...>  — mostra os erros de cada caso
if (process.argv[2] === 'ver') {
  (async () => {
    for (const seed of process.argv.slice(3).map(Number)) {
      const c = makeCase(seed); const ctx = E.makeCtx(c.cfg);
      const g = await E.generate(ctx, E.buildRows(ctx, {}), { seed }); const ev = E.evaluate(ctx, g.rows);
      console.log('--- seed', seed, 'inicio', c.cfg.start, 'semanas', c.cfg.weeks, 'pessoas', c.n);
      console.log('turnos', ctx.shifts.map(s => s.id + ':' + s.start + '-' + s.end + ' liq' + s.netH + ' noturno' + s.nightMin + ' min' + s.min).join(' | '));
      ev.violations.filter(v => v.sev === 'erro').slice(0, 4).forEach(v => {
        const e = c.cfg.employees.find(x => x.id === v.empId) || {};
        console.log(' ', v.type, v.dates[0], v.msg.slice(0, 170), '| pessoa', JSON.stringify({ nasc: e.nascimento, ap: e.aprendiz, apf: e.aprendizFundamental, turno: e.turno, folgaFixa: e.folgaFixa, h: e.horasContrato }));
      });
    }
  })();
} else (async () => {
  const stats ={ cases: 0, withErrors: 0, viableWithWarn: 0, viableCases: 0, byType: {}, worstMs: 0 };
  const bad = [];
  for (let k = 0; k < CASES; k++) {
    const seed = SEED0 + k;
    const c = makeCase(seed);
    const ctx = E.makeCtx(c.cfg);
    const t0 = Date.now();
    const g = await E.generate(ctx, E.buildRows(ctx, {}), { seed });
    const ms = Date.now() - t0;
    stats.worstMs = Math.max(stats.worstMs, ms);
    // reavalia por completo (não só o modo rápido)
    const ev = E.evaluate(ctx, g.rows);
    stats.cases++;
    // turnos da empresa que nunca poderiam ser legais (acima de 8h24 ou sem intervalo mínimo): nenhum motor resolve isso
    const legalAny = ctx.shifts.some(s => s.netH <= 8.4 + 1e-9 && s.brk >= s.needBrk);
    if (!legalAny) { stats.configInvalida = (stats.configInvalida || 0) + 1; process.stdout.write('c'); continue; }
    if (c.viable) stats.viableCases++;
    const errs = ev.violations.filter(v => v.sev === 'erro');
    if (errs.length) {
      stats.withErrors++;
      const types = {};
      errs.forEach(v => { types[v.type] = (types[v.type] || 0) + 1; stats.byType[v.type] = (stats.byType[v.type] || 0) + 1; });
      bad.push({ seed, n: c.n, shifts: c.cfg.shifts.length, weeks: c.cfg.weeks, viable: c.viable, types });
    }
    const covWarn = ev.violations.filter(v => v.type === 'cobertura').length;
    // déficit sem explicação (nem feriado sem convenção, nem turno ilegal): equipe comporta a demanda e mesmo assim faltou gente
    const unexplained = ev.violations.filter(v => v.type === 'cobertura' && !/É feriado|não é usado/.test(v.msg)).length;
    if (c.viable && unexplained > 0) (stats.unexplained = stats.unexplained || []).push(seed + ':' + unexplained);
    if (c.viable && covWarn > 0) { stats.viableWithWarn++; (stats.viableWarnSeeds = stats.viableWarnSeeds || []).push(seed + ':' + covWarn); }
    process.stdout.write((errs.length ? 'E' : covWarn ? 'w' : '.') + (ms > 15000 ? '!' : ''));
  }
  console.log('\n' + JSON.stringify(stats));
  bad.forEach(b => console.log('ERRO seed=' + b.seed + ' n=' + b.n + ' turnos=' + b.shifts + ' sem=' + b.weeks + ' viavel=' + b.viable + ' ' + JSON.stringify(b.types)));
  process.exit(stats.withErrors ? 1 : 0);
})();

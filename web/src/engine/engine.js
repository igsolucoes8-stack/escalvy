/* Motor de regras + gerador de escala 5x2
 * Sem dependência de DOM: roda no navegador (window.Engine) e no Node (testes).
 * Base: regras_escala_5x2.md (seções 2 a 12).
 *
 * Conceitos
 *  - Período = N semanas completas (segunda a domingo).
 *  - row[i]  = código do dia i do funcionário: id do turno | 'F' (folga) | null (não definido).
 *    Os primeiros PAD (=7) dias são o "passado" (período anterior), usados só para
 *    checar dias seguidos / descanso / domingos na virada de período.
 *  - Resultado da validação: 'invalido' | 'pendente' | 'valido'.
 *    'pendente' = nenhuma violação, mas a vigência do regime de transição ainda não foi
 *    confirmada oficialmente (rules.vigenciaConfirmada). Nunca declaramos "juridicamente válida".
 */
(function (root) {
  'use strict';

  const PAD = 7;

  // Regime de transição da 5x2 — HIPÓTESE (seção 2 do documento de regras).
  // Não é legislação confirmada: confira Diário Oficial, Planalto e convenção coletiva.
  const TRANSICAO_PADRAO = [
    { de: '',           ate: '2026-12-15', maxHorasSemana: 44, minFolgas: 1, divisor: 220 },
    { de: '2026-12-16', ate: '2027-12-15', maxHorasSemana: 42, minFolgas: 2, divisor: 210 },
    { de: '2027-12-16', ate: '',           maxHorasSemana: 40, minFolgas: 2, divisor: 200 }
  ];

  const DEFAULT_RULES = {
    transicao: TRANSICAO_PADRAO,
    vigenciaConfirmada: false,  // só o usuário marca, depois de conferir as fontes oficiais
    maxDiasSeguidos: 6,         // seção 3: não mais de 6 dias consecutivos sem repouso
    maxHorasDia: 8,             // jornada diária normal (horas líquidas)
    compensacaoValida: false,   // existe regime de compensação válido? (permite até 10h/dia)
    minDescansoHoras: 11,       // seção 3: intervalo entre jornadas (CLT art. 66)
    domingoACada: 3,            // comércio: 1 domingo de folga a cada 3 (Lei 10.101/2000); 0 = não verifica
    intervaloReduzido: false,   // convenção coletiva permite intervalo de 30 min (acima de 6h)
    flexibilizacao: false,      // seção 5: HIPÓTESE, só ative com instrumento coletivo
    feriados: ['2026-12-25', '2027-01-01'],
    liminar8h24: true,          // liminar STF 12/11/2026 (sujeita a referendo): 42h em 5 dias = 8h24 por dia na fase de 42h
    aplicarArt386: true,        // mulher: domingo livre a cada 2 (CLT art. 386); usa o campo sexo do funcionário
    atividade: 'comercio',      // 'comercio' | 'autorizada' | 'industria' | 'servicos' | 'outra'
    cctFeriados: false,         // a convenção coletiva autoriza trabalho em feriados? (Portaria MTE 1.316/2026)
    permitirExtras: false,      // seção 6: horas acima do limite viram extras planejadas (senão, erro)
    adicionalHE: 50,            // adicional mínimo de 50%
    extrasModo: 'pagar',        // 'pagar' = hora extra na folha | 'banco' = lança no banco de horas
    bancoPrazo: 'mes',          // seção 7: 'mes' (individual) | 'seis' (individual escrito) | 'ano' (coletivo)
    alvoFolgas: 2              // 5x2: o gerador sempre busca 5 dias de trabalho e 2 de folga
  };

  const DOW_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const DOW_LONG = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

  const TYPE_LABEL = {
    folgas: 'Folgas',
    horas_semana: 'Carga semanal',
    horas_dia: 'Jornada diária',
    seguidos: 'Dias seguidos',
    descanso: 'Descanso entre turnos',
    domingo: 'Domingos',
    intervalo: 'Intervalo no turno',
    feriado: 'Feriado',
    feriado_cct: 'Feriado sem convenção',
    protecao: 'Menor / aprendiz',
    preferencia: 'Folga fixa',
    horas_extras: 'Horas extras',
    banco: 'Banco de horas',
    cobertura: 'Cobertura',
    sem_turno: 'Sem turno permitido',
    indisponivel: 'Ausência informada'
  };

  // Base normativa mostrada em cada alerta. "(hipótese a confirmar)" some quando a vigência é confirmada.
  const SOURCE = {
    folgas: 'EC 141/2026, art. 6º e art. 7º, XV (confira a convenção coletiva)',
    horas_semana: 'EC 141/2026, art. 6º: teto semanal da transição (confira a convenção coletiva)',
    horas_dia: 'CF art. 7º, XIII; CLT arts. 58-59; liminar STF 12/11/2026 para 8h24 (sujeita a referendo)',
    seguidos: 'CLT art. 67 e Lei 605/1949 (repouso semanal)',
    descanso: 'CLT art. 66 (11h entre jornadas)',
    domingo: 'Lei 10.101/2000 (comércio) e CLT art. 386',
    intervalo: 'CLT art. 71 (intervalo no turno)',
    feriado: 'Lei 605/1949 e convenção coletiva',
    feriado_cct: 'Portaria MTE 1.316/2026 e legislação municipal (comércio exige convenção coletiva)',
    protecao: 'CLT arts. 404, 411-413 e 432; CF art. 7º, XXXIII (conferir texto oficial)',
    preferencia: 'Combinado com o funcionário',
    horas_extras: 'CLT art. 59 (adicional mínimo de 50%). Pagar extras não dispensa os repousos',
    banco: 'CLT art. 59 §§ 2º, 5º e 6º (prazos do banco de horas)',
    cobertura: 'Demanda mínima definida pela empresa',
    sem_turno: 'CLT arts. 404, 411-413 e 432; CF art. 7º, XXXIII (conferir texto oficial)',
    indisponivel: 'Ausência informada pelo gestor (férias, atestado ou pedido)'
  };

  // Peso de cada tipo na função de custo do gerador
  const WEIGHT = {
    folgas: 1000, horas_semana: 700, horas_dia: 700, seguidos: 1000, descanso: 900,
    domingo: 600, intervalo: 700, feriado: 30, preferencia: 200, cobertura: 150,
    horas_extras: 25, banco: 500, protecao: 1000, feriado_cct: 800, indisponivel: 3000
  };

  /* ---------- datas ---------- */
  const pad2 = n => String(n).padStart(2, '0');
  function parseISO(iso) { const p = iso.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])); }
  function toISO(d) { return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()); }
  function addDays(iso, n) { const d = parseISO(iso); d.setUTCDate(d.getUTCDate() + n); return toISO(d); }
  function dowOf(iso) { return parseISO(iso).getUTCDay(); }
  function fmtDM(iso) { const p = iso.split('-'); return p[2] + '/' + p[1]; }
  function fmtBR(iso) { const p = iso.split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
  function mondayOnOrAfter(iso) { const d = dowOf(iso); return addDays(iso, d === 1 ? 0 : (8 - d) % 7); }
  function timeToMin(t) { const p = String(t).split(':').map(Number); return p[0] * 60 + (p[1] || 0); }
  function minToHHMM(m) { m = ((m % 1440) + 1440) % 1440; return pad2(Math.floor(m / 60)) + ':' + pad2(m % 60); }
  function fmtH(h) { return (Math.round(h * 10) / 10).toString().replace('.', ',') + 'h'; }

  // Regime de transição vigente numa data (seção 12, passo 1)
  function regimeAt(rules, date) {
    const t = rules.transicao || [];
    for (let i = 0; i < t.length; i++) {
      if ((!t[i].de || date >= t[i].de) && (!t[i].ate || date <= t[i].ate)) return t[i];
    }
    return t[t.length - 1] || { maxHorasSemana: 44, minFolgas: 1 };
  }

  /* ---------- contexto ---------- */
  function makeCtx(cfg) {
    const rules = Object.assign({}, DEFAULT_RULES, cfg.rules || {});
    const shifts = cfg.shifts.map(function (s) {
      const st = timeToMin(s.start);
      let en = timeToMin(s.end);
      if (en <= st) en += 1440;
      const gross = en - st;
      const brk = +s.brk || 0;
      const netMin = Math.max(0, gross - brk);
      // seção 3: até 4h sem intervalo; >4h até 6h = 15 min; >6h = 1h (30 min se a convenção permitir)
      const needBrk = netMin > 360 ? (rules.intervaloReduzido ? 30 : 60) : netMin > 240 ? 15 : 0;
      // minutos dentro da faixa noturna (22h às 5h) — CLT art. 73 (conferir texto)
      const ov = (a, b) => Math.max(0, Math.min(en, b) - Math.max(st, a));
      const nightMin = ov(0, 300) + ov(1320, 1740);
      return { id: s.id, name: s.name, start: s.start, end: s.end, brk: brk, needBrk: needBrk,
        min: +s.min || 0, startMin: st, grossMin: gross, netH: netMin / 60, nightMin: nightMin };
    });
    const shiftMap = {};
    shifts.forEach(s => { shiftMap[s.id] = s; });
    const weeks = cfg.weeks || 4;
    const N = weeks * 7;
    const dates = [], dows = [];
    for (let i = 0; i < PAD + N; i++) {
      const d = addDays(cfg.start, i - PAD);
      dates.push(d); dows.push(dowOf(d));
    }
    // regime de cada semana: se a semana atravessa a virada, vale o mais rígido
    const weekRegime = [];
    for (let w = 0; w < weeks; w++) {
      let maxH = Infinity, minF = 0;
      const used = [];
      for (let d = 0; d < 7; d++) {
        const r = regimeAt(rules, dates[PAD + w * 7 + d]);
        if (used.indexOf(r) < 0) used.push(r);
        maxH = Math.min(maxH, r.maxHorasSemana);
        minF = Math.max(minF, r.minFolgas);
      }
      weekRegime.push({ maxHorasSemana: maxH, minFolgas: minF, regimes: used });
    }
    const holidays = {};
    (rules.feriados || []).forEach(d => { holidays[d] = true; });
    const dailyCap = rules.compensacaoValida ? Math.max(rules.maxHorasDia, 10) : rules.maxHorasDia;
    // limite diário na data: na fase de 42h a liminar do STF admite 8h24 (5 dias x 8h24 = 42h)
    const capDia = date => {
      let cap = dailyCap;
      if (rules.liminar8h24 && regimeAt(rules, date).maxHorasSemana === 42) cap = Math.max(cap, 8.4);
      return cap;
    };
    const srcOf = t => {
      const s = SOURCE[t] || '';
      return rules.vigenciaConfirmada ? s.replace(' (confira a convenção coletiva)', '') : s;
    };
    const feriadoExigeCCT = rules.atividade === 'comercio' && !rules.cctFeriados;
    // dias bloqueados por ausência informada: { idEmpregado: { índiceDoDia: 'F' } }
    const lock = {};
    cfg.employees.forEach(e => {
      (e.indisponivel || []).forEach(d => {
        const i = dates.indexOf(d);
        if (i >= PAD) (lock[e.id] = lock[e.id] || {})[i] = 'F';
      });
    });
    return { rules, shifts, shiftMap, employees: cfg.employees, start: cfg.start, weeks, N, PAD,
      dates, dows, weekRegime, holidays, dailyCap, capDia, feriadoExigeCCT, srcOf, lock };
  }

  function buildRows(ctx, grid) {
    const rows = {};
    ctx.employees.forEach(function (e) {
      const g = (grid && grid[e.id]) || {};
      rows[e.id] = ctx.dates.map(d => g[d] || null);
    });
    return rows;
  }

  function cloneRows(rows) {
    const o = {};
    Object.keys(rows).forEach(k => { o[k] = rows[k].slice(); });
    return o;
  }

  /* ---------- horas, extras e banco de horas (seções 6 e 7) ---------- */
  function weekCarga(ctx, emp, w) {
    const cap = ctx.weekRegime[w].maxHorasSemana;
    const c = +emp.horasContrato;
    return c > 0 ? Math.min(cap, c) : cap;
  }

  // Horas escaladas por semana, extras (acima da carga) e horas a menos (abaixo da carga)
  function weeklyStats(ctx, emp, row) {
    const out = [];
    for (let w = 0; w < ctx.weeks; w++) {
      const a = PAD + w * 7;
      let hours = 0;
      const wd = [];
      for (let i = a; i < a + 7; i++) {
        const c = row[i];
        const s = c && c !== 'F' ? ctx.shiftMap[c] : null;
        if (s) { hours += s.netH; wd.push(ctx.dates[i]); }
      }
      const carga = weekCarga(ctx, emp, w);
      const regs = ctx.weekRegime[w].regimes;
      const strict = regs.reduce((m, r) => r.maxHorasSemana < m.maxHorasSemana ? r : m, regs[0]);
      out.push({ w: w, start: ctx.dates[a], end: ctx.dates[a + 6], hours: hours, carga: carga,
        extras: Math.max(0, hours - carga), shortfall: Math.max(0, carga - hours),
        divisor: strict.divisor || 220, workDates: wd });
    }
    return out;
  }

  const monthIdx = iso => { const p = iso.split('-'); return (+p[0]) * 12 + (+p[1]); };

  // Banco de horas em lotes (primeiro a entrar, primeiro a ser compensado).
  // Extras entram no fim da semana; semanas abaixo da carga compensam o saldo; lote vencido é sinalizado.
  function bankProjection(ctx, emp, stats) {
    const lots = [], expired = [];
    const saldo0 = Math.max(0, +emp.saldoBanco || 0);
    if (saldo0 > 0) lots.push({ date: ctx.dates[PAD - 1], hours: saldo0 });
    const lim = ctx.rules.bancoPrazo === 'ano' ? 12 : ctx.rules.bancoPrazo === 'seis' ? 6 : 0;
    stats.forEach(function (s) {
      if (s.extras > 0) lots.push({ date: s.end, hours: s.extras });
      let use = s.shortfall;
      for (let k = 0; k < lots.length && use > 0; k++) {
        const t = Math.min(lots[k].hours, use);
        lots[k].hours -= t; use -= t;
      }
      const now = monthIdx(s.end);
      for (let k = lots.length - 1; k >= 0; k--) {
        const l = lots[k];
        if (l.hours <= 1e-9) { lots.splice(k, 1); continue; }
        const age = now - monthIdx(l.date);
        const vencido = lim === 0 ? age >= 1 : (age > lim || (age === lim && +s.end.slice(8) > +l.date.slice(8)));
        if (vencido) { expired.push({ date: l.date, hours: l.hours, week: s }); lots.splice(k, 1); }
      }
    });
    return { saldo0: saldo0, saldoFinal: lots.reduce((a, l) => a + l.hours, 0), expired: expired };
  }

  // Resumo de horas e custo estimado (seção 6). Valor-hora = salário / divisor do regime da semana.
  function summary(ctx, rows) {
    const adic = +ctx.rules.adicionalHE || 50;
    const list = ctx.employees.map(function (e) {
      const stats = weeklyStats(ctx, e, rows[e.id]);
      const bp = bankProjection(ctx, e, stats);
      const sal = +e.salario > 0 ? +e.salario : null;
      let extras = 0, total = 0, extrasValor = 0;
      stats.forEach(s => {
        extras += s.extras; total += s.hours;
        if (sal) extrasValor += s.extras * (sal / s.divisor) * (1 + adic / 100);
      });
      const last = stats[stats.length - 1];
      // trabalho noturno: hora reduzida de 52min30s e adicional de 20% (CLT art. 73, conferir texto)
      let nightMin = 0;
      for (let i = PAD; i < PAD + ctx.N; i++) {
        const c = rows[e.id][i], s = c && c !== 'F' ? ctx.shiftMap[c] : null;
        if (s) nightMin += s.nightMin;
      }
      const vh = sal ? sal / last.divisor : null;
      const noturnoHoras = nightMin / 52.5;
      const noturnoExtraValor = vh == null ? null : (noturnoHoras * 1.2 - nightMin / 60) * vh;
      return { emp: e, stats: stats, total: total, extras: extras,
        nightMin: nightMin, noturnoHoras: noturnoHoras, noturnoExtraValor: noturnoExtraValor,
        salario: sal, valorHora: sal ? sal / last.divisor : null, divisor: last.divisor,
        extrasValor: sal ? (ctx.rules.extrasModo === 'banco' ? 0 : extrasValor) : null,
        extrasNoBanco: ctx.rules.extrasModo === 'banco' ? extras : 0,
        bancoInicial: bp.saldo0, bancoFinal: bp.saldoFinal };
    });
    return { employees: list,
      totalHoras: list.reduce((a, x) => a + x.total, 0),
      totalExtras: list.reduce((a, x) => a + x.extras, 0),
      totalExtrasValor: list.reduce((a, x) => a + (x.extrasValor || 0), 0) };
  }

  // idade na data (anos completos) e menor de 18
  function ageAt(birth, date) {
    const b = birth.split('-').map(Number), d = date.split('-').map(Number);
    return d[0] - b[0] - ((d[1] < b[1] || (d[1] === b[1] && d[2] < b[2])) ? 1 : 0);
  }
  function isMenor(emp, date) { return !!emp.nascimento && ageAt(emp.nascimento, date) < 18; }

  /* ---------- validação por funcionário ---------- */
  function validateEmployee(ctx, emp, row, fast) {
    const rules = ctx.rules, shiftMap = ctx.shiftMap, dates = ctx.dates, dows = ctx.dows;
    const out = [];
    const W = i => { const c = row[i]; return (c && c !== 'F') ? (shiftMap[c] || null) : null; };
    const mk = (type, sev, dl, weight, msg) => {
      out.push({ type: type, sev: sev, empId: emp.id, dates: dl, weight: weight,
        msg: fast ? '' : msg(), src: fast ? '' : ctx.srcOf(type) });
    };

    // semana a semana: folgas e carga horária (regime vigente na data)
    let totalOffs = 0, reqOffs = 0, lastWd = [];
    for (let w = 0; w < ctx.weeks; w++) {
      const a = PAD + w * 7;
      const reg = ctx.weekRegime[w];
      const minF = rules.flexibilizacao ? Math.min(1, reg.minFolgas) : reg.minFolgas;
      let offs = 0, hours = 0;
      const wd = [];
      for (let i = a; i < a + 7; i++) {
        const s = W(i);
        if (s) { hours += s.netH; wd.push(dates[i]); } else offs++;
      }
      totalOffs += offs; reqOffs += reg.minFolgas; lastWd = wd;
      const label = () => fmtDM(dates[a]) + ' a ' + fmtDM(dates[a + 6]);
      if (offs < minF) {
        mk('folgas', 'erro', wd, minF - offs,
          () => 'Semana ' + label() + ': ' + offs + ' folga' + (offs === 1 ? '' : 's') + ' — o mínimo é ' + minF + '.');
      }
      // limite = teto do regime, ou a jornada contratual se for menor (não aumentar jornada de quem trabalha menos)
      const carga = weekCarga(ctx, emp, w);
      if (hours > carga + 1e-9) {
        const viaContrato = carga < reg.maxHorasSemana;
        if (rules.permitirExtras) {
          mk('horas_extras', 'aviso', wd, hours - carga,
            () => 'Semana ' + label() + ': ' + fmtH(hours - carga) + ' de horas extras (' + fmtH(hours) + ' escaladas, limite ' + fmtH(carga) +
              ') — adicional mínimo de ' + rules.adicionalHE + '%' + (rules.extrasModo === 'banco' ? ', lançadas no banco de horas.' : ', a pagar.'));
        } else {
          mk('horas_semana', 'erro', wd, 1 + (hours - carga) / 4,
            () => 'Semana ' + label() + ': ' + fmtH(hours) + ' trabalhadas — o máximo é ' + fmtH(carga) +
              (viaContrato ? ' (jornada contratual)' : '') + '. Se as extras forem planejadas, ative “permitir horas extras” em Regras.');
        }
      }
    }
    // banco de horas: horas que passaram do prazo sem compensação
    if (rules.extrasModo === 'banco' && rules.permitirExtras) {
      const bp = bankProjection(ctx, emp, weeklyStats(ctx, emp, row));
      bp.expired.forEach(x => {
        mk('banco', 'erro', x.week.workDates.length ? x.week.workDates : [x.week.end], x.hours,
          () => fmtH(x.hours) + ' do banco de horas (geradas em ' + fmtDM(x.date) + ') passaram do prazo de ' +
            ({ mes: 'compensação no mesmo mês', seis: '6 meses', ano: '1 ano' }[rules.bancoPrazo] || '') + ' sem compensação.');
      });
    }
    if (rules.flexibilizacao && totalOffs < reqOffs) {
      mk('folgas', 'erro', lastWd, reqOffs - totalOffs,
        () => 'Flexibilização: ' + totalOffs + ' folgas em ' + ctx.weeks + ' semanas — a média exige ' + reqOffs + '.');
    }

    // jornada diária e intervalo no turno (agrupados por turno para não inundar os alertas)
    const dayBad = {}, brkBad = {}, prot = {};
    const addProt = (s, motivo, date) => {
      const k = s.id + '|' + motivo;
      (prot[k] = prot[k] || { s: s, motivo: motivo, dates: [] }).dates.push(date);
    };
    for (let i = PAD; i < PAD + ctx.N; i++) {
      const s = W(i);
      if (!s) continue;
      if (s.netH > ctx.capDia(dates[i]) + 1e-9) (dayBad[s.id] = dayBad[s.id] || []).push(dates[i]);
      if (s.brk < s.needBrk) (brkBad[s.id] = brkBad[s.id] || []).push(dates[i]);
      // proteção do menor de 18 e do aprendiz (CLT arts. 404, 411-413, 432)
      const menor = isMenor(emp, dates[i]);
      if (menor && s.nightMin > 0) addProt(s, 'noturno', dates[i]);
      if (menor && s.netH > 8 + 1e-9) addProt(s, 'prorrog', dates[i]);
      if (emp.aprendiz && s.netH > (emp.aprendizFundamental ? 8 : 6) + 1e-9) addProt(s, 'aprendiz', dates[i]);
    }
    Object.keys(prot).forEach(k => {
      const p = prot[k];
      mk('protecao', 'erro', p.dates, 2, () => {
        if (p.motivo === 'noturno') return 'Menor de 18 anos no turno ' + p.s.name + ' (' + p.s.start + '–' + p.s.end + '): trabalho noturno (22h às 5h) é proibido.';
        if (p.motivo === 'prorrog') return 'Menor de 18 anos no turno ' + p.s.name + ': jornada de ' + fmtH(p.s.netH) + ' — o máximo é 8h, sem prorrogação.';
        return 'Aprendiz no turno ' + p.s.name + ': ' + fmtH(p.s.netH) + ' — o máximo é ' + (emp.aprendizFundamental ? '8h (fundamental completo)' : '6h') + ' por dia, sem prorrogação ou compensação.';
      });
    });
    Object.keys(dayBad).forEach(id => {
      const s = shiftMap[id];
      const cap = ctx.capDia(dayBad[id][0]);
      mk('horas_dia', 'erro', dayBad[id], 1 + (s.netH - cap),
        () => 'Turno ' + s.name + ': jornada de ' + fmtH(s.netH) + ' — o máximo é ' + fmtH(cap) +
          (rules.compensacaoValida ? '.' : ' (acima de 8h exige regime de compensação válido; na fase de 42h a liminar do STF admite 8h24).'));
    });
    Object.keys(brkBad).forEach(id => {
      const s = shiftMap[id];
      mk('intervalo', 'erro', brkBad[id], 1,
        () => 'Turno ' + s.name + ': ' + fmtH(s.netH) + ' de trabalho exige intervalo de ' + s.needBrk +
          ' min, mas o turno tem ' + s.brk + ' min.');
    });

    // dias seguidos
    for (let i = 0; i < row.length;) {
      if (!W(i)) { i++; continue; }
      let j = i;
      while (j < row.length && W(j)) j++;
      const len = j - i;
      if (len > rules.maxDiasSeguidos) {
        const inP = [];
        for (let k = i; k < j; k++) if (k >= PAD) inP.push(dates[k]);
        if (inP.length) {
          const a = i, b = j - 1;
          mk('seguidos', 'erro', inP, len - rules.maxDiasSeguidos,
            () => len + ' dias seguidos sem folga (' + fmtDM(dates[a]) + ' a ' + fmtDM(dates[b]) + ') — o máximo é ' + rules.maxDiasSeguidos + '.');
        }
      }
      i = j;
    }

    // descanso mínimo entre turnos
    for (let i = PAD; i < PAD + ctx.N; i++) {
      const p = W(i - 1), c = W(i);
      if (p && c) {
        const gap = (1440 + c.startMin - (p.startMin + p.grossMin)) / 60;
        if (gap < rules.minDescansoHoras - 1e-9) {
          const dl = [i - 1, i].filter(x => x >= PAD).map(x => dates[x]);
          mk('descanso', 'erro', dl, Math.ceil(rules.minDescansoHoras - gap),
            () => 'Só ' + fmtH(gap) + ' de descanso entre ' + fmtDM(dates[i - 1]) + ' (' + p.name + ', até ' +
              minToHHMM(p.startMin + p.grossMin) + ') e ' + fmtDM(dates[i]) + ' (' + c.name + ', a partir das ' +
              c.start + ') — o mínimo é ' + rules.minDescansoHoras + 'h.');
        }
      }
    }

    // domingos: 1 de folga a cada K (art. 386: revezamento quinzenal => K = 2)
    let K = +rules.domingoACada || 0;
    const quinz = !!emp.domingoQuinzenal || (emp.sexo === 'F' && rules.aplicarArt386);
    if (quinz) K = K ? Math.min(K, 2) : 2;
    if (K > 0) {
      let run = [];
      const flush = () => {
        if (run.length >= K) {
          const inP = run.filter(x => x >= PAD).map(x => dates[x]);
          if (inP.length) {
            const r = run.slice();
            mk('domingo', 'erro', inP, r.length - K + 1,
              () => r.length + ' domingos seguidos trabalhados (' + r.map(x => fmtDM(dates[x])).join(', ') +
                ') — precisa de 1 domingo de folga a cada ' + K + (quinz ? ' (revezamento quinzenal, CLT art. 386).' : '.'));
          }
        }
        run = [];
      };
      for (let i = 0; i < row.length; i++) {
        if (dows[i] !== 0) continue;
        if (W(i)) run.push(i); else flush();
      }
      flush();
    }

    // feriados trabalhados (aviso: exige autorização da atividade e pagamento/folga compensatória)
    for (let i = PAD; i < PAD + ctx.N; i++) {
      if (W(i) && ctx.holidays[dates[i]]) {
        if (ctx.feriadoExigeCCT) {
          mk('feriado_cct', 'erro', [dates[i]], 1,
            () => fmtDM(dates[i]) + ' é feriado: no comércio, trabalhar em feriado exige autorização em convenção coletiva (e a lei municipal). Se a sua convenção autoriza, marque isso em Regras.');
        } else {
          mk('feriado', 'aviso', [dates[i]], 1,
            () => fmtDM(dates[i]) + ' é feriado: confirme a autorização da atividade e a regra de pagamento em dobro ou folga compensatória.');
        }
      }
    }

    // menor/aprendiz sem nenhum turno permitido: fica de folga em vez de ser escalado fora da lei
    if (isProtected(ctx, emp) && !allowedShifts(ctx, emp).length) {
      mk('sem_turno', 'aviso', [dates[PAD]], 0, () => emp.name + ' não tem turno permitido: ' +
        (emp.aprendiz ? 'aprendiz trabalha no máximo ' + (emp.aprendizFundamental ? '8h' : '6h') + ' por dia' : 'menor de 18 anos não faz turno noturno nem passa de 8h') +
        '. Cadastre um turno adequado em Regras; até lá a pessoa fica de folga.');
    }

    // ausência informada (férias, atestado, "não pode trabalhar dia X"): dia bloqueado
    const lk = ctx.lock && ctx.lock[emp.id];
    if (lk) {
      for (let i = PAD; i < PAD + ctx.N; i++) {
        if (lk[i] === 'F' && W(i)) {
          mk('indisponivel', 'aviso', [dates[i]], 1,
            () => emp.name + ' não pode trabalhar em ' + fmtDM(dates[i]) + ' (ausência informada).');
        }
      }
    }

    // folga fixa (preferência combinada com o funcionário)
    const fx = emp.folgaFixa || [];
    if (fx.length) {
      for (let i = PAD; i < PAD + ctx.N; i++) {
        if (W(i) && fx.indexOf(dows[i]) >= 0) {
          mk('preferencia', 'aviso', [dates[i]], 1,
            () => fmtDM(dates[i]) + ' é ' + DOW_LONG[dows[i]] + ', folga fixa combinada.');
        }
      }
    }
    return out;
  }

  /* ---------- cobertura ---------- */
  function coverageStats(ctx, rows) {
    const per = [];
    for (let d = 0; d < ctx.N; d++) {
      const i = PAD + d;
      const by = {};
      let total = 0;
      for (let s = 0; s < ctx.shifts.length; s++) by[ctx.shifts[s].id] = 0;
      for (let k = 0; k < ctx.employees.length; k++) {
        const c = rows[ctx.employees[k].id][i];
        if (c && c !== 'F' && ctx.shiftMap[c]) { by[c]++; total++; }
      }
      per.push({ date: ctx.dates[i], dow: ctx.dows[i], total: total, by: by });
    }
    return per;
  }

  function coverageViolations(ctx, rows, fast) {
    const out = [];
    coverageStats(ctx, rows).forEach(function (p) {
      ctx.shifts.forEach(function (s) {
        if (s.min > 0 && p.by[s.id] < s.min) {
          out.push({ type: 'cobertura', sev: 'aviso', empId: null, dates: [p.date], shiftId: s.id,
            weight: s.min - p.by[s.id], src: fast ? '' : ctx.srcOf('cobertura'),
            msg: fast ? '' : fmtDM(p.date) + ' (' + DOW_SHORT[p.dow] + ') — ' + s.name + ': ' +
              p.by[s.id] + ' de ' + s.min + ' pessoas (déficit de cobertura; a escala não viola regras para preencher a vaga).' +
              (ctx.holidays[p.date] && ctx.feriadoExigeCCT ? ' É feriado e, no comércio, isso exige convenção coletiva: se a sua autoriza, marque em Regras.' : '') +
              (s.brk < s.needBrk ? ' Este turno não tem o intervalo mínimo de ' + s.needBrk + ' min e por isso não é usado: ajuste em Regras.' : '') +
              (s.netH > ctx.capDia(p.date) + 1e-9 ? ' Este turno passa do limite diário de ' + fmtH(ctx.capDia(p.date)) + ' e por isso não é usado: ajuste o horário em Regras.' : '') });
        }
      });
    });
    return out;
  }

  function coverageCost(ctx, rows) {
    const per = coverageStats(ctx, rows);
    let c = 0, sum = 0;
    per.forEach(function (p) {
      sum += p.total;
      ctx.shifts.forEach(function (s) {
        if (s.min > 0 && p.by[s.id] < s.min) c += WEIGHT.cobertura * (s.min - p.by[s.id]);
      });
    });
    const avg = sum / (per.length || 1);
    per.forEach(function (p) { c += 2 * (p.total - avg) * (p.total - avg); });
    return c;
  }

  /* ---------- avaliação completa ---------- */
  function evaluate(ctx, rows, fast) {
    let v = [];
    ctx.employees.forEach(function (e) { v = v.concat(validateEmployee(ctx, e, rows[e.id], fast)); });
    v = v.concat(coverageViolations(ctx, rows, fast));
    v.sort(function (a, b) {
      if (a.sev !== b.sev) return a.sev === 'erro' ? -1 : 1;
      return a.dates[0] < b.dates[0] ? -1 : a.dates[0] > b.dates[0] ? 1 : 0;
    });
    let errors = 0, warnings = 0, holidayWarnings = 0;
    v.forEach(x => {
      if (x.sev === 'erro') errors++;
      else if (x.type === 'feriado') holidayWarnings++; // trabalho em feriado é para conferir, não é "problema"
      else warnings++;
    });
    // seção 12, passo 10: válido, inválido ou pendente de confirmação normativa
    const status = errors ? 'invalido' : (ctx.rules.vigenciaConfirmada ? 'valido' : 'pendente');
    return { violations: v, errors: errors, warnings: warnings, holidayWarnings: holidayWarnings, status: status };
  }

  // Regimes que valem no período (para mostrar ao usuário)
  function regimesDoPeriodo(ctx) {
    const seen = [];
    ctx.weekRegime.forEach(w => w.regimes.forEach(r => { if (seen.indexOf(r) < 0) seen.push(r); }));
    return seen;
  }

  /* ---------- custo (gerador) ---------- */
  function violationCost(v) { return (WEIGHT[v.type] || 500) * v.weight; }

  function softCost(ctx, emp, row) {
    let c = 0;
    // a preferência só conta se o turno preferido for permitido à pessoa (aprendiz e menor têm limites legais)
    const pref = emp.turno && ctx.shiftMap[emp.turno] && allowedShifts(ctx, emp).indexOf(ctx.shiftMap[emp.turno]) >= 0 ? emp.turno : null;
    const alvo = ctx.rules.alvoFolgas;
    // 5x2 de verdade: 5 dias trabalhados e 2 de folga; folga além do alvo = carga abaixo do contratado
    for (let w = 0; w < ctx.weeks; w++) {
      let offs = 0;
      for (let i = PAD + w * 7; i < PAD + w * 7 + 7; i++) {
        const cd = row[i];
        if (!(cd && cd !== 'F' && ctx.shiftMap[cd])) offs++;
      }
      if (offs > alvo) c += 40 * (offs - alvo);
      // carga abaixo do contratado: evita que turnos curtos (ex.: o de 6h do aprendiz) sejam dados a quem tem jornada cheia
      let hours = 0;
      for (let i = PAD + w * 7; i < PAD + w * 7 + 7; i++) {
        const cd = row[i];
        if (cd && cd !== 'F' && ctx.shiftMap[cd]) hours += ctx.shiftMap[cd].netH;
      }
      const dayMax = Math.max(0, ...allowedShifts(ctx, emp).map(s => s.netH));
      const target = Math.min(weekCarga(ctx, emp, w), dayMax * (7 - alvo));
      if (hours < target - 2.5) c += 10 * (target - 2.5 - hours);
    }
    for (let i = PAD; i < PAD + ctx.N; i++) {
      const code = row[i];
      const s = code && code !== 'F' ? ctx.shiftMap[code] : null;
      if (s) {
        if (pref && pref !== s.id) c += 40;
        const pc = row[i - 1];
        if (pc && pc !== 'F' && pc !== code && ctx.shiftMap[pc]) c += 2;
      } else if (i < PAD + ctx.N - 1) {
        const a = row[i - 1], b = row[i + 1];
        if (a && a !== 'F' && b && b !== 'F') c += 3; // folga isolada
      }
    }
    return c;
  }

  /* ---------- gerador (recozimento simulado) ---------- */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const tick = () => new Promise(r => setTimeout(r, 0));

  // Turnos que a pessoa pode fazer sem quebrar a lei: jornada diária e intervalo do próprio turno, proteção do menor
  // (sem noturno, até 8h) e do aprendiz (até 6h, ou 8h com fundamental completo).
  // - Se nenhum turno da empresa passa e a pessoa é comum, devolve todos: o erro aparece e aponta o turno a corrigir.
  // - Se a pessoa é menor/aprendiz e nenhum turno serve, devolve [] e ela fica de folga com um aviso
  //   (nunca é escalada em turno proibido).
  function isProtected(ctx, e) {
    const d0 = ctx.dates[PAD], d1 = ctx.dates[PAD + ctx.N - 1];
    return !!e.aprendiz || isMenor(e, d0) || isMenor(e, d1);
  }
  function allowedShifts(ctx, e) {
    const cache = ctx._allowed || (ctx._allowed = {});
    if (cache[e.id]) return cache[e.id];
    const d0 = ctx.dates[PAD], d1 = ctx.dates[PAD + ctx.N - 1];
    const menor = isMenor(e, d0) || isMenor(e, d1);
    const cap = e.aprendiz ? (e.aprendizFundamental ? 8 : 6) : Infinity;
    let maxDay = 0;
    for (let i = PAD; i < PAD + ctx.N; i++) maxDay = Math.max(maxDay, ctx.capDia(ctx.dates[i]));
    const legal = ctx.shifts.filter(s => s.netH <= maxDay + 1e-9 && s.brk >= s.needBrk);
    const ok = legal.filter(s => !(menor && (s.nightMin > 0 || s.netH > 8 + 1e-9)) && s.netH <= cap + 1e-9);
    const res = ok.length ? ok : (isProtected(ctx, e) ? [] : ctx.shifts);
    return (cache[e.id] = res);
  }

  function initWeek(ctx, emp, row, w, k, rnd) {
    const a = PAD + w * 7;
    const fixed = emp.folgaFixa || [];
    const offs = [];
    for (let d = 0; d < 7; d++) if (fixed.indexOf(ctx.dows[a + d]) >= 0) offs.push(d);
    let guard = 0;
    while (offs.length < ctx.rules.alvoFolgas && guard++ < 30) {
      let cand = [];
      offs.forEach(d => { [d - 1, d + 1].forEach(x => { if (x >= 0 && x < 7 && offs.indexOf(x) < 0) cand.push(x); }); });
      const pick = cand.length ? cand[Math.floor(rnd() * cand.length)] : Math.floor(rnd() * 7);
      if (offs.indexOf(pick) < 0) offs.push(pick);
    }
    const allowed = allowedShifts(ctx, emp);
    if (!allowed.length) { for (let d = 0; d < 7; d++) row[a + d] = 'F'; return; }
    const withMin = allowed.filter(s => s.min > 0);
    const pool = withMin.length ? withMin : allowed;
    const prefOk = emp.turno && ctx.shiftMap[emp.turno] && allowed.indexOf(ctx.shiftMap[emp.turno]) >= 0;
    const sid = prefOk ? emp.turno : pool[k % pool.length].id;
    for (let d = 0; d < 7; d++) row[a + d] = offs.indexOf(d) >= 0 ? 'F' : sid;
  }

  async function optimize(ctx, rowsIn, opts) {
    opts = opts || {};
    const rows = cloneRows(rowsIn);
    if (!ctx.shifts.length || !ctx.employees.length) return { rows: rows, cost: 0 };
    const rnd = mulberry32(opts.seed != null ? opts.seed : (Date.now() & 0x7fffffff));
    const rint = n => Math.floor(rnd() * n);
    const candidates = ctx.employees.filter(e => !opts.mutable || opts.mutable.indexOf(e.id) >= 0);
    // quem não tem nenhum turno permitido (menor/aprendiz sem turno adequado) fica de folga e não entra na busca
    const noShift = candidates.filter(e => !allowedShifts(ctx, e).length);
    noShift.forEach(e => { for (let i = PAD; i < PAD + ctx.N; i++) rows[e.id][i] = 'F'; });
    const mutable = candidates.filter(e => noShift.indexOf(e) < 0);
    const weeks = ctx.weeks;
    if (!mutable.length) return { rows: rows, cost: 0 };

    // preenche semanas ainda sem escala (ou tudo, na geração do zero)
    ctx.employees.forEach(function (e, k) {
      if (mutable.indexOf(e) < 0) return;
      for (let w = 0; w < weeks; w++) {
        const a = PAD + w * 7;
        let blank = true;
        for (let i = a; i < a + 7; i++) if (rows[e.id][i]) { blank = false; break; }
        if (opts.init === 'all' || blank) initWeek(ctx, e, rows[e.id], w, k, rnd);
      }
    });
    // demais nulos viram folga para a otimização trabalhar com valores definidos
    mutable.forEach(e => { for (let i = PAD; i < PAD + ctx.N; i++) if (!rows[e.id][i]) rows[e.id][i] = 'F'; });

    // dias travados: ausências informadas (sempre folga) + ajustes pontuais pedidos agora (opts.locks).
    // O gerador nunca mexe nessas células.
    const lockOf = {};
    ctx.employees.forEach(e => {
      const a = ctx.lock && ctx.lock[e.id], b = opts.locks && opts.locks[e.id];
      if (a || b) lockOf[e.id] = Object.assign({}, a, b);
    });
    Object.keys(lockOf).forEach(id => {
      if (!rows[id]) return;
      Object.keys(lockOf[id]).forEach(i => { rows[id][+i] = lockOf[id][i]; });
    });

    const orig = cloneRows(rows);
    const penalty = opts.penalty || 0;
    const empCost = function (e, row) {
      let c = 0;
      const vs = validateEmployee(ctx, e, row, true);
      for (let i = 0; i < vs.length; i++) c += violationCost(vs[i]);
      c += softCost(ctx, e, row);
      if (penalty) {
        const o = orig[e.id];
        for (let i = PAD; i < PAD + ctx.N; i++) if (row[i] !== o[i]) c += penalty;
      }
      return c;
    };

    const ec = {};
    let cur = 0;
    ctx.employees.forEach(e => { ec[e.id] = empCost(e, rows[e.id]); cur += ec[e.id]; });
    let covCur = coverageCost(ctx, rows);
    cur += covCur;
    let best = cloneRows(rows), bestCost = cur;

    const sidsOf = {};
    ctx.employees.forEach(e => { sidsOf[e.id] = allowedShifts(ctx, e).map(s => s.id); });
    const isW = (row, i) => { const c = row[i]; return !!(c && c !== 'F' && ctx.shiftMap[c]); };

    function move(row, sids, lk) {
      const w = rint(weeks), a = PAD + w * 7, r = rnd();
      const undo = [];
      let bad = false;
      const set = (i, v) => {
        if (lk && lk[i] !== undefined && lk[i] !== v) bad = true; // célula travada: a jogada é descartada
        undo.push([i, row[i]]); row[i] = v;
      };
      const work = [], off = [];
      for (let i = a; i < a + 7; i++) (isW(row, i) ? work : off).push(i);
      if (r < 0.40) { // troca dia de trabalho com dia de folga na semana
        if (!work.length || !off.length) return null;
        const i = work[rint(work.length)], j = off[rint(off.length)];
        set(j, row[i]); set(i, 'F');
      } else if (r < 0.58) { // muda o turno de um dia
        if (!work.length || sids.length < 2) return null;
        const i = work[rint(work.length)];
        set(i, sids[rint(sids.length)]);
      } else if (r < 0.72) { // muda o turno da semana inteira
        if (!work.length) return null;
        const s = sids[rint(sids.length)];
        work.forEach(i => set(i, s));
      } else if (r < 0.84) { // vira o dia (folga <-> trabalho)
        const i = a + rint(7);
        if (isW(row, i)) set(i, 'F'); else set(i, sids[rint(sids.length)]);
      } else { // gira a semana um dia para o lado
        const dir = rnd() < 0.5 ? 1 : -1;
        const vals = [];
        for (let d = 0; d < 7; d++) vals.push(row[a + d]);
        for (let d = 0; d < 7; d++) set(a + d, vals[(d + dir + 7) % 7]);
      }
      if (bad) { for (let k = undo.length - 1; k >= 0; k--) row[undo[k][0]] = undo[k][1]; return null; }
      return undo;
    }

    const iters = opts.iterations || 25000;
    const T0 = opts.T0 || 40, T1 = 0.4;
    for (let it = 0; it < iters; it++) {
      if (it % 1500 === 0) {
        if (opts.onProgress) opts.onProgress(it / iters);
        await tick();
      }
      const t = T0 * Math.pow(T1 / T0, it / iters);
      const e = mutable[rint(mutable.length)];
      const row = rows[e.id];
      const undo = move(row, sidsOf[e.id], lockOf[e.id]);
      if (!undo) continue;
      const nE = empCost(e, row);
      const nC = coverageCost(ctx, rows);
      const delta = (nE - ec[e.id]) + (nC - covCur);
      if (delta <= 0 || rnd() < Math.exp(-delta / t)) {
        ec[e.id] = nE; covCur = nC; cur += delta;
        if (cur < bestCost - 1e-9) { bestCost = cur; best = cloneRows(rows); }
      } else {
        for (let k = undo.length - 1; k >= 0; k--) row[undo[k][0]] = undo[k][1];
      }
    }
    if (opts.onProgress) opts.onProgress(1);
    return { rows: best, cost: bestCost };
  }

  // Monta a escala do zero; tenta alguns reinícios até zerar os problemas.
  async function generate(ctx, rowsIn, opts) {
    opts = opts || {};
    const tries = opts.restarts || 4;
    let best = null;
    for (let t = 0; t < tries; t++) {
      const res = await optimize(ctx, rowsIn, {
        init: 'all', penalty: 0, iterations: opts.iterations || 25000,
        seed: (opts.seed != null ? opts.seed : Date.now() & 0x7fffffff) + t * 7919,
        onProgress: p => { if (opts.onProgress) opts.onProgress((t + p) / tries); }
      });
      const ev = evaluate(ctx, res.rows, true);
      const score = ev.errors * 1000 + ev.warnings * 100 + res.cost * 1e-4;
      if (!best || score < best.score) best = { rows: res.rows, ev: ev, score: score };
      // zerou tudo, ou já tentou duas vezes sem erro (déficits de cobertura inevitáveis não valem mais reinícios)
      if (ev.errors === 0 && (ev.warnings === 0 || t >= 1)) break;
    }
    return best;
  }

  // Reajusta uma escala pronta depois que as preferências de alguém mudaram (pedido à IA).
  // Garantia: o resultado NUNCA tem mais erros de regra do que a escala de partida; se a preferência
  // só puder ser atendida quebrando a lei, a escala anterior é mantida (changed = false).
  //
  // opts.edits = [{ empId, date, code }] (code 'F' ou id de turno): ajustes pontuais pedidos ("Ana trabalha de
  // manhã dia 20", "troca A com B"). Cada ajuste só entra se a escala final não ficar com mais erros do que antes;
  // os recusados voltam em "rejected" com o motivo. Ausências informadas (ctx.lock) ficam sempre de folga.
  async function applyPreferences(ctx, rowsIn, opts) {
    opts = opts || {};
    const score = ev => ev.errors * 1000 + ev.warnings * 100;
    const base = cloneRows(rowsIn);
    Object.keys(ctx.lock || {}).forEach(id => {
      if (!base[id]) return;
      Object.keys(ctx.lock[id]).forEach(i => { base[id][+i] = 'F'; });
    });
    const evBase = evaluate(ctx, base, true);
    const seed0 = opts.seed != null ? opts.seed : Date.now() & 0x7fffffff;
    const rescues = opts.rescues || 3;
    let step = 0, steps = 1;
    const prog = p => { if (opts.onProgress) opts.onProgress(Math.min(0.99, (step + p) / steps)); };

    // ajustes válidos x recusados de saída
    const rejected = [];
    const edits = [];
    (opts.edits || []).forEach(ed => {
      const i = ctx.dates.indexOf(ed.date);
      if (!base[ed.empId] || i < PAD || i >= PAD + ctx.N) return rejected.push({ edit: ed, why: 'fora do período da escala' });
      if (ed.code !== 'F' && !ctx.shiftMap[ed.code]) return rejected.push({ edit: ed, why: 'turno inexistente' });
      if (ctx.lock && ctx.lock[ed.empId] && ctx.lock[ed.empId][i] === 'F' && ed.code !== 'F') return rejected.push({ edit: ed, why: 'a pessoa está ausente nesse dia' });
      // dois ajustes na mesma célula: vale o último
      const dup = edits.findIndex(x => x.empId === ed.empId && x.idx === i);
      if (dup >= 0) edits.splice(dup, 1);
      edits.push({ empId: ed.empId, date: ed.date, idx: i, code: ed.code });
    });

    async function attempt(list) {
      const rows0 = cloneRows(base), locks = {};
      list.forEach(ed => { rows0[ed.empId][ed.idx] = ed.code; (locks[ed.empId] = locks[ed.empId] || {})[ed.idx] = ed.code; });
      const ev0 = evaluate(ctx, rows0, true);
      let best = { rows: rows0, ev: ev0, sc: score(ev0) };
      const consider = res => {
        const ev = evaluate(ctx, res.rows, true), sc = score(ev);
        if (sc < best.sc) best = { rows: res.rows, ev: ev, sc: sc };
      };
      consider(await optimize(ctx, cloneRows(rows0), { penalty: 3, iterations: 16000, T0: 12, seed: seed0 + step, locks: locks, onProgress: prog }));
      // ainda com erro de regra: tenta de novo, mudando menos a escala (como o botão Corrigir)
      for (let t = 0; t < rescues && best.ev.errors > 0; t++) {
        consider(await optimize(ctx, cloneRows(best.rows), { penalty: 20, iterations: 12000, T0: 10, seed: seed0 + step + 101 * (t + 1), locks: locks, onProgress: prog }));
      }
      step++;
      return best;
    }

    let final = null, applied = [];
    if (edits.length) {
      steps = 1 + edits.length;
      const all = await attempt(edits);
      if (all.ev.errors <= evBase.errors) { final = all; applied = edits; }
      else {
        // entra um por vez, só os que não pioram as regras
        let acc = [];
        for (const ed of edits) {
          const r = await attempt(acc.concat([ed]));
          if (r.ev.errors <= evBase.errors) { acc.push(ed); final = r; }
          else rejected.push({ edit: ed, why: 'quebraria uma regra da escala' });
        }
        applied = acc;
      }
    }
    if (!final) { steps = steps + 1; final = await attempt([]); }
    // garantia final: nunca mais erros do que o ponto de partida
    if (final.ev.errors > evBase.errors) { final = { rows: base, ev: evBase, sc: score(evBase) }; applied = []; }
    if (opts.onProgress) opts.onProgress(1);
    let changed = false;
    for (const id of Object.keys(rowsIn)) {
      for (let i = PAD; i < PAD + ctx.N && !changed; i++) if ((final.rows[id][i] || null) !== (rowsIn[id][i] || null)) changed = true;
      if (changed) break;
    }
    return { rows: final.rows, ev: final.ev, changed: changed, errors: final.ev.errors, applied: applied, rejected: rejected };
  }

  /* ---------- dados de exemplo ---------- */
  function demoState(startISO) {
    return {
      start: startISO,
      weeks: 4,
      rules: JSON.parse(JSON.stringify(DEFAULT_RULES)),
      shifts: [
        { id: 'm', name: 'Manhã', start: '08:00', end: '17:00', brk: 60, min: 2 },
        { id: 't', name: 'Tarde', start: '13:00', end: '22:00', brk: 60, min: 2 },
        { id: 'i', name: 'Intermediário', start: '10:00', end: '19:00', brk: 60, min: 0 }
      ],
      employees: [
        { id: 'e1', name: 'Ana Souza', role: 'Caixa', turno: 'm', folgaFixa: [], salario: 1900, sexo: 'F' },
        { id: 'e2', name: 'Bruno Lima', role: 'Caixa', turno: '', folgaFixa: [], salario: 1900, sexo: 'M' },
        { id: 'e3', name: 'Carla Dias', role: 'Atendente', turno: '', folgaFixa: [0], salario: 1800, sexo: 'F' },
        { id: 'e4', name: 'Diego Alves', role: 'Atendente', turno: 't', folgaFixa: [], salario: 1800, sexo: 'M' },
        { id: 'e5', name: 'Elisa Rocha', role: 'Estoquista', turno: '', folgaFixa: [], salario: 2000, sexo: 'F' },
        { id: 'e6', name: 'Felipe Nunes', role: 'Vendedor', turno: '', folgaFixa: [], salario: 2200, sexo: 'M' },
        { id: 'e7', name: 'Gabriela Reis', role: 'Vendedora', turno: '', folgaFixa: [], salario: 2200, sexo: 'F' },
        { id: 'e8', name: 'Henrique Melo', role: 'Vendedor', turno: '', folgaFixa: [], salario: 2000, sexo: 'M' }
      ],
      grid: {}
    };
  }

  const Engine = {
    PAD, DEFAULT_RULES, TRANSICAO_PADRAO, DOW_SHORT, DOW_LONG, TYPE_LABEL,
    addDays, dowOf, fmtDM, fmtBR, fmtH, mondayOnOrAfter, minToHHMM, regimeAt, regimesDoPeriodo,
    makeCtx, buildRows, cloneRows, validateEmployee, coverageStats, evaluate,
    weeklyStats, bankProjection, summary, ageAt, isMenor,
    optimize, generate, applyPreferences, demoState
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
  root.Engine = Engine;
})(typeof window !== 'undefined' ? window : globalThis);

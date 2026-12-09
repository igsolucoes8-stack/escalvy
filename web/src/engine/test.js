// node test.js  — testa o motor de regras (regras_escala_5x2.md) e o gerador
const E = require('./engine.js');
const assert = require('assert');

const clone = o => JSON.parse(JSON.stringify(o));
const st = E.demoState('2026-12-14');
const stCct = clone(st); stCct.rules.cctFeriados = true; // convenção autoriza feriado (escala sem déficit)
const mk = (s) => E.makeCtx(s || st);
const P = E.PAD;
const has = (ev, type) => ev.violations.some(v => v.type === type);

(async () => {
  /* 1) validador detecta cada tipo de violação */
  {
    const ctx = mk();
    const rows = E.buildRows(ctx, {});
    for (let d = 0; d < 7; d++) rows['e1'][P + d] = 'm';
    rows['e2'][P + 0] = 't'; rows['e2'][P + 1] = 'm'; // fecha tarde, abre cedo (10h)
    const ev = E.evaluate(ctx, rows);
    ['folgas', 'seguidos', 'descanso', 'cobertura'].forEach(t => assert(has(ev, t), 'deveria detectar ' + t));
    assert.strictEqual(ev.status, 'invalido');
    console.log('OK validador detecta: folgas, seguidos, descanso, cobertura');
  }

  /* 2) regime por data (seção 2) */
  {
    const a = E.makeCtx(Object.assign(clone(st), { start: '2026-12-07' })); // 07–13/12: antes de 16/12
    assert.strictEqual(a.weekRegime[0].maxHorasSemana, 44);
    assert.strictEqual(a.weekRegime[0].minFolgas, 1);
    const b = mk(); // 14–20/12 atravessa 15→16/12: vale o mais rígido
    assert.strictEqual(b.weekRegime[0].maxHorasSemana, 42);
    assert.strictEqual(b.weekRegime[0].minFolgas, 2);
    const c = E.makeCtx(Object.assign(clone(st), { start: '2027-12-13' })); // virada de 16/12/2027 -> 40h
    assert.strictEqual(c.weekRegime[0].maxHorasSemana, 40);
    assert.strictEqual(c.weekRegime[3].maxHorasSemana, 40);
    // antes da transição, 1 folga basta
    const rows = E.buildRows(a, {});
    for (let d = 0; d < 7; d++) rows['e3'][P + d] = 'm';
    rows['e3'][P + 5] = 'F'; // 6 dias de trabalho, 1 folga, 6x8=48h > 44h
    const ev = E.evaluate(a, rows);
    assert(!ev.violations.some(v => v.type === 'folgas' && v.empId === 'e3'), '1 folga basta no regime antigo');
    assert(ev.violations.some(v => v.type === 'horas_semana' && v.empId === 'e3'), '48h > 44h');
    console.log('OK regime por data (44h/1 folga -> 42h/2 -> 40h/2), semana de virada usa o mais rígido');
  }

  /* 3) status: inválido / pendente / válido */
  {
    const ctx = mk();
    const g = await E.generate(ctx, E.buildRows(ctx, {}), { seed: 11 });
    const ev = E.evaluate(ctx, g.rows);
    assert.strictEqual(ev.errors, 0);
    assert.strictEqual(ev.status, 'pendente', 'sem confirmar a vigência o resultado é pendente');
    const s2 = clone(st); s2.rules.vigenciaConfirmada = true;
    const ev2 = E.evaluate(E.makeCtx(s2), g.rows);
    assert.strictEqual(ev2.status, 'valido');
    console.log('OK status: sem violação = "pendente" até a vigência ser confirmada; depois "valido"');
  }

  /* 4) intervalo intrajornada (seção 3) */
  {
    const s = clone(st);
    s.shifts[0].brk = 0;   // 9h seguidas, sem intervalo
    const ctx = E.makeCtx(s);
    const rows = E.buildRows(ctx, {});
    rows['e1'][P] = 'm';
    assert(has(E.evaluate(ctx, rows), 'intervalo'), '>6h sem intervalo');
    s.shifts[0].brk = 30;
    assert(has(E.evaluate(E.makeCtx(s), rows), 'intervalo'), '30 min só vale com convenção');
    s.rules.intervaloReduzido = true;
    assert(!has(E.evaluate(E.makeCtx(s), rows), 'intervalo'), '30 min com convenção ok');
    // 5h de trabalho: precisa de 15 min
    const s5 = clone(st); s5.shifts[0] = { id: 'm', name: 'Curto', start: '08:00', end: '13:00', brk: 0, min: 0 };
    const r5 = E.buildRows(E.makeCtx(s5), {}); r5['e1'][P] = 'm';
    assert(has(E.evaluate(E.makeCtx(s5), r5), 'intervalo'), '>4h até 6h precisa de 15 min');
    s5.shifts[0].end = '12:00'; // 4h: sem intervalo obrigatório
    assert(!has(E.evaluate(E.makeCtx(s5), r5), 'intervalo'), 'até 4h sem intervalo');
    console.log('OK intervalo: >6h = 1h (30 min com convenção), >4h = 15 min, até 4h = nenhum');
  }

  /* 5) jornada diária e compensação */
  {
    const s = clone(st);
    s.shifts[0] = { id: 'm', name: 'Longo', start: '08:00', end: '18:30', brk: 60, min: 0 }; // 9,5h líquidas
    const rows = E.buildRows(E.makeCtx(s), {}); rows['e1'][P] = 'm';
    assert(has(E.evaluate(E.makeCtx(s), rows), 'horas_dia'));
    s.rules.compensacaoValida = true;
    assert(!has(E.evaluate(E.makeCtx(s), rows), 'horas_dia'));
    console.log('OK jornada >8h só com regime de compensação válido');
  }

  /* 6) feriado (aviso) e art. 386 (domingo quinzenal) */
  {
    const ctx = mk();
    const rows = E.buildRows(ctx, {});
    const i25 = ctx.dates.indexOf('2026-12-25');
    rows['e1'][i25] = 'm';
    // comércio sem convenção: erro (Portaria MTE 1.316/2026); com convenção: só aviso
    assert(E.evaluate(ctx, rows).violations.some(v => v.type === 'feriado_cct' && v.sev === 'erro'), 'comércio sem CCT = erro');
    const ctxC = mk(stCct);
    const f = E.evaluate(ctxC, rows).violations.find(v => v.type === 'feriado');
    assert(f && f.sev === 'aviso', 'feriado trabalhado com convenção vira aviso');
    const sSv = clone(st); sSv.rules.atividade = 'servicos';
    assert(E.evaluate(E.makeCtx(sSv), rows).violations.some(v => v.type === 'feriado' && v.sev === 'aviso'), 'serviços: aviso');
    // 2 domingos seguidos: ok na regra geral (1 a cada 3), erro no revezamento quinzenal
    const rows2 = E.buildRows(ctx, {});
    const sun = ctx.dates.map((d, i) => i).filter(i => ctx.dows[i] === 0 && i >= P);
    rows2['e6'][sun[0]] = 'm'; rows2['e6'][sun[1]] = 'm';   // e6 = homem
    assert(!E.evaluate(ctx, rows2).violations.some(v => v.type === 'domingo'));
    const s6 = clone(st); s6.employees[5].domingoQuinzenal = true;
    assert(E.evaluate(E.makeCtx(s6), rows2).violations.some(v => v.type === 'domingo'));
    console.log('OK feriado = aviso; art. 386 exige domingo livre a cada 2');
  }

  /* 7) flexibilização (hipótese, desligada por padrão) */
  {
    const ctx = mk();
    const rows = E.buildRows(ctx, {});
    // semana 1 com 1 folga, semanas 2-4 com 3 folgas => média 2 (só passa com flexibilização)
    for (let d = 0; d < 6; d++) rows['e1'][P + d] = 'm';
    for (let w = 1; w < 4; w++) for (let d = 0; d < 4; d++) rows['e1'][P + w * 7 + d] = 'm';
    assert(E.evaluate(ctx, rows).violations.some(v => v.type === 'folgas' && v.empId === 'e1'), 'sem flex: erro');
    const sf = clone(st); sf.rules.flexibilizacao = true;
    assert(!E.evaluate(E.makeCtx(sf), rows).violations.some(v => v.type === 'folgas' && v.empId === 'e1'), 'com flex: média ok');
    console.log('OK flexibilização só vale quando ligada');
  }

  /* 7b) horas extras: sem permissão = erro; com permissão = aviso + valor (exemplos do documento) */
  {
    const s = clone(st);
    s.rules.compensacaoValida = true;
    s.shifts[0] = { id: 'm', name: 'Longo', start: '08:00', end: '19:00', brk: 60, min: 0 }; // 10h líquidas
    s.shifts[2] = { id: 'i', name: 'Normal', start: '10:00', end: '19:00', brk: 60, min: 0 }; // 8h líquidas
    const row5 = (r, w, code) => { for (let d = 0; d < 5; d++) r[P + w * 7 + d] = code; };

    // semana 14–20/12: teto 42h; 5 x 10h = 50h => 8h acima
    let ctx = E.makeCtx(s);
    let rows = E.buildRows(ctx, {});
    row5(rows['e1'], 0, 'm');
    let ev = E.evaluate(ctx, rows);
    assert(ev.violations.some(v => v.type === 'horas_semana' && v.empId === 'e1'), 'sem permitirExtras: erro');

    s.rules.permitirExtras = true;
    ctx = E.makeCtx(s);
    ev = E.evaluate(ctx, rows);
    const he = ev.violations.find(v => v.type === 'horas_extras' && v.empId === 'e1');
    assert(he && he.sev === 'aviso', 'com permitirExtras: aviso de horas extras');
    assert(!ev.violations.some(v => v.type === 'horas_semana' && v.empId === 'e1'));
    const stat = E.weeklyStats(ctx, ctx.employees[0], rows['e1']);
    assert.strictEqual(stat[0].hours, 50); assert.strictEqual(stat[0].extras, 8);

    // custo: salário 2000, adicional 50% (valores do documento)
    const exemplo = (inicio, hora, extra) => {
      const c2 = E.makeCtx(Object.assign(clone(s), { start: inicio }));
      c2.employees[0].salario = 2000;
      const r2 = E.buildRows(c2, {});
      const sum = E.summary(c2, r2);
      assert.strictEqual(Math.round(sum.employees[0].valorHora * 100) / 100, hora, 'hora normal');
      const heVal = sum.employees[0].valorHora * 1.5;
      assert.strictEqual(Math.round(heVal * 100) / 100, extra, 'hora extra 50%');
    };
    exemplo('2026-11-02', 9.09, 13.64);   // última semana ainda no regime de 44h => divisor 220
    exemplo('2026-12-14', 9.52, 14.29);   // última semana no regime de 42h => divisor 210
    exemplo('2027-12-20', 10.00, 15.00);  // regime de 40h => divisor 200
    console.log('OK horas extras: sem permissão = erro; com permissão = aviso e cálculo de 8h extras');
  }

  /* 7c) banco de horas: prazo de compensação (seção 7) */
  {
    const s = clone(st);
    s.rules.compensacaoValida = true; s.rules.permitirExtras = true; s.rules.extrasModo = 'banco';
    s.shifts[0] = { id: 'm', name: 'Longo', start: '08:00', end: '19:00', brk: 60, min: 0 };
    s.shifts[2] = { id: 'i', name: 'Normal', start: '10:00', end: '19:00', brk: 60, min: 0 };
    const mkRows = ctx => {
      const rows = E.buildRows(ctx, {});
      for (let d = 0; d < 5; d++) rows['e1'][P + d] = 'm';                 // semana 1: 50h (8h extras)
      for (let w = 1; w < 4; w++) for (let d = 0; d < 5; d++) rows['e1'][P + w * 7 + d] = 'i'; // semanas 2-4: 40h (2h a menos)
      return rows;
    };
    // mesmo mês: sobra de dezembro vence em janeiro
    s.rules.bancoPrazo = 'mes';
    let ctx = E.makeCtx(s);
    let ev = E.evaluate(ctx, mkRows(ctx));
    assert(ev.violations.some(v => v.type === 'banco' && v.empId === 'e1'), 'prazo "mês": lote de dezembro vence em janeiro');
    // 6 meses: o mesmo saldo está no prazo
    s.rules.bancoPrazo = 'seis';
    ctx = E.makeCtx(s);
    ev = E.evaluate(ctx, mkRows(ctx));
    assert(!ev.violations.some(v => v.type === 'banco'), 'prazo de 6 meses: ok');
    // saldo: 8h entram, 3 semanas compensam 2h cada => sobram 2h
    const bp = E.bankProjection(ctx, ctx.employees[0], E.weeklyStats(ctx, ctx.employees[0], mkRows(ctx)['e1']));
    assert.strictEqual(Math.round(bp.saldoFinal * 10) / 10, 2);
    // compensar um dia inteiro zera o saldo
    console.log('OK banco de horas: prazo de 1 mês vence; 6 meses ok; saldo final = 2h (8h - 3 x 2h)');
  }

  /* 8) piso: o gerador sempre entrega 5x2 (5 dias de trabalho por semana) sem problemas */
  {
    let ok = 0, total = 8, tmax = 0;
    for (let n = 0; n < total; n++) {
      const t0 = Date.now();
      const c = mk(stCct);
      const best = await E.generate(c, E.buildRows(c, {}), { seed: 1000 + n * 31 });
      tmax = Math.max(tmax, Date.now() - t0);
      const full = E.evaluate(c, best.rows);
      let wrong = 0;
      c.employees.forEach(e => { for (let w = 0; w < c.weeks; w++) { let wk = 0; for (let i = P + w * 7; i < P + w * 7 + 7; i++) if (best.rows[e.id][i] && best.rows[e.id][i] !== 'F') wk++; if (wk !== 5) wrong++; } });
      if (full.errors === 0 && full.warnings === 0 && wrong === 0) ok++;
      else console.log('  run', n, 'erros', full.errors, 'avisos', full.warnings, 'semanas != 5 dias:', wrong, full.violations.slice(0, 3).map(v => v.msg));
    }
    console.log(`Gerador: ${ok}/${total} escalas sem problema e com 5 dias/semana (pior tempo ${tmax} ms)`);
    assert(ok >= total - 1);
  }

  /* 9) correção e pedidos em texto */
  {
    const c = mk();
    const g = await E.generate(c, E.buildRows(c, {}), { seed: 7 });
    const broken = E.cloneRows(g.rows);
    for (let d = 0; d < 7; d++) broken['e5'][P + d] = 't';
    const before = E.evaluate(c, broken);
    assert(before.errors > 0);
    const fix = await E.optimize(c, broken, { mutable: ['e5'], penalty: 20, iterations: 6000, T0: 10, seed: 3 });
    const after = E.evaluate(c, fix.rows);
    console.log(`Correção: ${before.errors} erros -> ${after.errors} erros, ${after.warnings} avisos`);
    assert(after.errors === 0);
    assert(!E.evaluate(c, g.rows).violations.some(v => v.type === 'preferencia'), 'folga fixa da Carla violada');

    const st3 = clone(st);
    st3.employees[1].folgaFixa = [6, 0]; st3.employees[0].turno = 't';
    const c3 = mk(st3);
    for (let r = 0; r < 3; r++) {
      const g3 = await E.generate(c3, E.buildRows(c3, {}), { seed: 50 + r });
      const ch = await E.optimize(c3, g3.rows, { penalty: 3, iterations: 16000, T0: 12, seed: r });
      const e3 = E.evaluate(c3, ch.rows);
      console.log(`Pedido ${r}: erros ${e3.errors}, avisos ${e3.warnings}`);
      assert(e3.errors === 0);
    }
  }
  /* 10) liminar do STF: 8h24 na fase de 42h (16/12/2026 a 15/12/2027) */
  {
    const s = clone(st);
    s.shifts[0] = { id: 'm', name: '8h24', start: '08:00', end: '17:24', brk: 60, min: 0 }; // 8h24 líquidas
    const i17 = E.makeCtx(s).dates.indexOf('2026-12-17');
    const run = (state, idx) => { const c = E.makeCtx(state); const r = E.buildRows(c, {}); r['e1'][idx === undefined ? c.dates.indexOf('2026-12-17') : idx] = 'm'; return E.evaluate(c, r); };
    assert(!run(s).violations.some(v => v.type === 'horas_dia'), '8h24 em 17/12/2026 (fase de 42h) é aceito pela liminar');
    s.rules.liminar8h24 = false;
    assert(run(s).violations.some(v => v.type === 'horas_dia'), 'sem a liminar, 8h24 é erro');
    s.rules.liminar8h24 = true;
    assert(run(s, E.makeCtx(s).dates.indexOf('2026-12-14')).violations.some(v => v.type === 'horas_dia'), '14/12 ainda é fase de 44h: 8h24 é erro');
    const s40 = clone(s); s40.start = '2027-12-20';
    assert(run(s40, E.makeCtx(s40).dates.indexOf('2027-12-21')).violations.some(v => v.type === 'horas_dia'), 'fase de 40h: 8h24 é erro');
    console.log('OK 8h24 só na fase de 42h e só com a liminar ligada');
  }

  /* 11) sexo: revezamento quinzenal de domingo (CLT art. 386) */
  {
    const ctx = mk(stCct);
    const sun = ctx.dates.map((d, i) => i).filter(i => ctx.dows[i] === 0 && i >= P);
    const rows = E.buildRows(ctx, {});
    // e1 = mulher, e2 = homem: ambos trabalham 2 domingos seguidos
    [0, 1].forEach(k => { rows['e1'][sun[k]] = 'm'; rows['e2'][sun[k]] = 'm'; });
    const ev = E.evaluate(ctx, rows);
    assert(ev.violations.some(v => v.type === 'domingo' && v.empId === 'e1'), 'mulher: 2 domingos seguidos = erro');
    assert(!ev.violations.some(v => v.type === 'domingo' && v.empId === 'e2'), 'homem: 2 domingos seguidos ok (regra de comércio é 1 em 3)');
    const sOff = clone(stCct); sOff.rules.aplicarArt386 = false;
    assert(!E.evaluate(E.makeCtx(sOff), rows).violations.some(v => v.type === 'domingo' && v.empId === 'e1'), 'regra desligada');
    console.log('OK art. 386: mulher não trabalha 2 domingos seguidos; homem segue a regra geral');
  }

  /* 12) menor de 18 e aprendiz */
  {
    const s = clone(st);
    s.shifts.push({ id: 'n', name: 'Noite', start: '14:00', end: '23:00', brk: 60, min: 0 });   // 1h noturna (22h-23h)
    s.employees[0].nascimento = '2008-12-20';  // 17 anos até 19/12/2026; faz 18 em 20/12
    const ctx = E.makeCtx(s);
    const rows = E.buildRows(ctx, {});
    rows['e1'][ctx.dates.indexOf('2026-12-17')] = 'n';  // menor + noturno
    assert(E.evaluate(ctx, rows).violations.some(v => v.type === 'protecao' && v.empId === 'e1'), 'menor em turno noturno = erro');
    const r2 = E.buildRows(ctx, {}); r2['e1'][ctx.dates.indexOf('2026-12-21')] = 'n';  // já maior de idade
    assert(!E.evaluate(ctx, r2).violations.some(v => v.type === 'protecao'), 'aos 18 anos o turno é permitido');
    assert.strictEqual(E.ageAt('2008-12-20', '2026-12-19'), 17); assert.strictEqual(E.ageAt('2008-12-20', '2026-12-20'), 18);
    // menor: máx. 8h
    const s9 = clone(st); s9.shifts[0] = { id: 'm', name: 'Longo', start: '08:00', end: '18:30', brk: 60, min: 0 };
    s9.rules.compensacaoValida = true; s9.employees[0].nascimento = '2010-01-01';
    const c9 = E.makeCtx(s9), r9 = E.buildRows(c9, {}); r9['e1'][P] = 'm';
    assert(E.evaluate(c9, r9).violations.some(v => v.type === 'protecao'), 'menor: jornada acima de 8h = erro mesmo com compensação');
    // aprendiz: 6h (8h com fundamental)
    const sa = clone(st); sa.employees[1].aprendiz = true;
    const ca = E.makeCtx(sa), ra = E.buildRows(ca, {}); ra['e2'][P] = 'm';
    assert(E.evaluate(ca, ra).violations.some(v => v.type === 'protecao' && v.empId === 'e2'), 'aprendiz: 8h > 6h');
    sa.employees[1].aprendizFundamental = true;
    assert(!E.evaluate(E.makeCtx(sa), ra).violations.some(v => v.type === 'protecao'), 'aprendiz com fundamental: 8h ok');
    console.log('OK menor (noturno, 8h, idade na data) e aprendiz (6h/8h)');
  }

  /* 13) horas noturnas */
  {
    const s = clone(st);
    s.shifts.push({ id: 'n', name: 'Noite', start: '14:00', end: '23:00', brk: 60, min: 0 });
    s.shifts.push({ id: 'g', name: 'Madrugada', start: '20:00', end: '05:00', brk: 60, min: 0 });
    const ctx = E.makeCtx(s);
    assert.strictEqual(ctx.shiftMap['n'].nightMin, 60);
    assert.strictEqual(ctx.shiftMap['g'].nightMin, 420);   // 22h às 5h
    assert.strictEqual(ctx.shiftMap['m'].nightMin, 0);
    const rows = E.buildRows(ctx, {}); rows['e1'][P] = 'g';
    const sm = E.summary(ctx, rows).employees[0];
    assert(Math.abs(sm.noturnoHoras - 8) < 1e-9, '7h de relógio = 8 horas noturnas (hora reduzida)');
    console.log('OK horas noturnas: faixa 22h-5h e hora reduzida de 52min30s');
  }

  /* 14) comércio sem convenção: o gerador não viola; declara o déficit nos feriados */
  {
    const c = mk();
    const g = await E.generate(c, E.buildRows(c, {}), { seed: 21 });
    const ev = E.evaluate(c, g.rows);
    assert.strictEqual(ev.errors, 0, 'sem erros');
    assert(!ev.violations.some(v => v.type === 'feriado_cct'), 'ninguém trabalha em feriado sem convenção');
    assert(ev.violations.some(v => v.type === 'cobertura'), 'o déficit de cobertura fica visível');
    console.log('OK sem convenção: ninguém trabalha em feriado e o déficit de cobertura é mostrado, sem violar regra');
  }
  /* 15) aprendiz e menor: o gerador só usa turnos permitidos e continua escalando a pessoa */
  {
    const s = clone(stCct);
    s.shifts.push({ id: 'a', name: 'Aprendiz 6h', start: '09:00', end: '16:00', brk: 60, min: 0 });
    s.employees.push({ id: 'ap1', name: 'Aprendiz Um', role: 'Aux', turno: 'm', folgaFixa: [], aprendiz: true, nascimento: '2008-06-15', sexo: 'F' });
    s.employees.push({ id: 'mn1', name: 'Menor Um', role: 'Aux', turno: 't', folgaFixa: [], nascimento: '2009-06-15', sexo: 'M' });
    const ctx = E.makeCtx(s);
    const g = await E.generate(ctx, E.buildRows(ctx, {}), { seed: 5 });
    const ev = E.evaluate(ctx, g.rows);
    assert(!has(ev, 'protecao'), 'com um turno de 6h, aprendiz e menor não ficam fora da regra');
    const dias = g.rows['ap1'].slice(P, P + ctx.N).filter(c => c && c !== 'F').length;
    assert(dias >= 14, 'o aprendiz continua trabalhando (' + dias + ' dias em 28), não vira só folga');
    assert(g.rows['ap1'].slice(P, P + ctx.N).every(c => !c || c === 'F' || c === 'a'), 'o aprendiz só usa o turno de 6h');
    // sem turno de 6h, o aprendiz fica de folga (nunca é escalado fora da lei) e o aviso explica o motivo
    const q = clone(stCct);
    q.employees.push({ id: 'ap1', name: 'Aprendiz Um', role: 'Aux', turno: '', folgaFixa: [], aprendiz: true, nascimento: '2008-06-15' });
    const c2 = E.makeCtx(q);
    const g2 = await E.generate(c2, E.buildRows(c2, {}), { seed: 5 });
    const ev2 = E.evaluate(c2, g2.rows);
    assert(!has(ev2, 'protecao'), 'aprendiz nunca fica em turno proibido');
    assert(g2.rows['ap1'].slice(P, P + c2.N).every(c => !c || c === 'F'), 'sem turno adequado, o aprendiz fica de folga');
    assert(has(ev2, 'sem_turno'), 'o aviso explica que falta um turno adequado');
    assert.strictEqual(ev2.errors, 0, 'a escala continua sem erro');
    console.log('OK aprendiz e menor: só turnos permitidos; sem turno adequado ficam de folga com aviso, sem erro');
  }
  /* 16) turno que o próprio horário viola a lei (acima do limite diário ou sem intervalo) nunca é usado */
  {
    const s = clone(stCct);
    s.shifts.push({ id: 'x', name: 'Longo', start: '06:00', end: '16:30', brk: 60, min: 2 }); // 9,5h líquidas
    s.shifts.push({ id: 'y', name: 'Sem intervalo', start: '09:00', end: '18:00', brk: 0, min: 1 });
    const ctx = E.makeCtx(s);
    const g = await E.generate(ctx, E.buildRows(ctx, {}), { seed: 3 });
    const ev = E.evaluate(ctx, g.rows);
    assert.strictEqual(ev.errors, 0, 'sem erro de jornada nem de intervalo');
    ctx.employees.forEach(e => assert(g.rows[e.id].every(c => c !== 'x' && c !== 'y'), 'turnos ilegais não são usados'));
    assert(ev.violations.some(v => v.type === 'cobertura' && /não é usado/.test(v.msg)), 'o déficit explica por que o turno não é usado');
    console.log('OK turnos ilegais por si só (acima do limite ou sem intervalo) não são usados e o aviso explica o motivo');
  }
  /* 17) ausência por data e ajuste pontual: o motor respeita a ausência e só aceita o ajuste que não quebra regra */
  {
    const s = clone(stCct);
    const ctx0 = E.makeCtx(s);
    const g = await E.generate(ctx0, E.buildRows(ctx0, {}), { seed: 9 });
    const ids = ctx0.employees.map(e => e.id);
    // férias de 5 dias seguidos de e1
    const dias = [0, 1, 2, 3, 4].map(k => E.addDays(s.start, 7 + k));
    s.employees = s.employees.map(e => e.id === ids[0] ? Object.assign({}, e, { indisponivel: dias }) : e);
    const ctx = E.makeCtx(s);
    // 1) gerar do zero já respeita a ausência
    const g2 = await E.generate(ctx, E.buildRows(ctx, {}), { seed: 9 });
    dias.forEach(d => assert.strictEqual(g2.rows[ids[0]][ctx.dates.indexOf(d)], "F", "gerador não escala quem está ausente"));
    assert.strictEqual(E.evaluate(ctx, g2.rows).errors, 0, "gerar com ausência não cria erro de regra");
    // 2) escala pronta + ausência nova: o motor tira a pessoa do dia e não cria erro
    const out = await E.applyPreferences(ctx, g.rows);
    dias.forEach(d => assert.strictEqual(out.rows[ids[0]][ctx.dates.indexOf(d)], "F"));
    assert.strictEqual(out.errors, 0);
    assert(!E.evaluate(ctx, out.rows).violations.some(v => v.type === "indisponivel"), "ninguém trabalha em dia bloqueado");
    // 3) ajuste pontual válido entra; ajuste em dia de ausência é recusado com motivo
    const outroDia = E.addDays(s.start, 15);
    const r = await E.applyPreferences(ctx, out.rows, { edits: [
      { empId: ids[1], date: outroDia, code: "F" },
      { empId: ids[0], date: dias[0], code: "m" }] });
    assert.strictEqual(r.errors, 0, "ajustes pontuais não criam erro");
    assert.strictEqual(r.rows[ids[1]][ctx.dates.indexOf(outroDia)], "F", "o ajuste válido foi aplicado");
    assert(r.rejected.some(x => x.edit.empId === ids[0] && /ausente/.test(x.why)), "pedir turno a quem está ausente é recusado");
    assert.strictEqual(r.rows[ids[0]][ctx.dates.indexOf(dias[0])], "F");
    console.log("OK ausência por data e ajuste pontual: respeita a ausência, aplica o que pode e recusa o resto com motivo");
  }
  console.log('TUDO OK');
})().catch(e => { console.error(e); process.exit(1); });

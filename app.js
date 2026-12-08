(function () {
  'use strict';
  const E = window.Engine;
  const $ = s => document.querySelector(s);
  const KEY = 'escala-ia-v1';
  const PAL = [['#fef3c7', '#92400e'], ['#dbeafe', '#1e40af'], ['#ede9fe', '#5b21b6'],
    ['#dcfce7', '#166534'], ['#fce7f3', '#9d174d'], ['#cffafe', '#155e75']];
  const RULE_FIELDS = [
    { k: 'maxDiasSeguidos', label: 'Máximo de dias seguidos trabalhando', hint: 'Sem repouso semanal no meio (CLT art. 67). Não programe mais de 6.', min: 3, max: 6 },
    { k: 'maxHorasDia', label: 'Jornada normal por dia (horas)', hint: 'Horas líquidas. Acima de 8h só com regime de compensação válido.', min: 4, max: 8 },
    { k: 'minDescansoHoras', label: 'Descanso mínimo entre jornadas (horas)', hint: 'CLT art. 66: mínimo de 11h consecutivas. Pega o "fecha tarde, abre cedo".', min: 11, max: 16 },
    { k: 'domingoACada', label: '1 domingo de folga a cada N domingos', hint: 'Comércio: 3 (Lei 10.101/2000). Outras atividades: confira a norma específica. 0 desliga.', min: 0, max: 8 }
  ];
  const HE_FIELDS = [
    { k: 'adicionalHE', label: 'Adicional de hora extra (%)', hint: 'Mínimo de 50%, salvo percentual superior da convenção.', min: 50, max: 100 }
  ];
  const TR_FIELDS = [
    { f: 'de', label: 'De', type: 'date' }, { f: 'ate', label: 'Até', type: 'date' },
    { f: 'maxHorasSemana', label: 'Limite semanal (h)', type: 'number', min: 20, max: 44 },
    { f: 'minFolgas', label: 'Folgas por semana (mín.)', type: 'number', min: 0, max: 4 },
    { f: 'divisor', label: 'Divisor mensal', type: 'number', min: 150, max: 260 }
  ];
  const FLAGS = [
    { k: 'compensacaoValida', label: 'Tenho regime de compensação válido (permite jornadas de até 10h)', hint: 'Sem isso, jornada acima de 8h líquidas é erro.' },
    { k: 'intervaloReduzido', label: 'Minha convenção coletiva permite intervalo de 30 min em turnos acima de 6h', hint: 'Sem isso, turno acima de 6h exige 1h de intervalo (CLT art. 71).' },
    { k: 'flexibilizacao', label: 'Regime compensatório coletivo: média de 2 folgas no período (EC 141, art. 7º, § 2º)', hint: 'Exige convenção ou acordo coletivo. Garante ao menos 1 folga em cada semana.' },
    { k: 'liminar8h24', label: 'Aceitar jornada de 8h24 na fase de 42h (liminar do STF de 12/11/2026)', hint: 'A liminar ainda aguarda referendo do Plenário. Desligue se preferir o limite de 8h.' },
    { k: 'aplicarArt386', label: 'Revezamento de domingo para mulheres: domingo livre a cada 2 (CLT art. 386)', hint: 'Usa o campo sexo do cadastro. Desligue só se sua convenção coletiva substituir a regra.' }
  ];

  let state, view, hovered = null, menuCtx = null;

  /* ---------- util ---------- */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const letter = s => (s.name || '?').trim().charAt(0).toUpperCase();
  const fmtT = t => { const p = t.split(':'); return String(+p[0]) + (p[1] && p[1] !== '00' ? ':' + p[1] : ''); };
  const initials = n => n.trim().split(/\s+/).slice(0, 2).map(x => x.charAt(0).toUpperCase()).join('');
  const hue = s => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360; return h; };
  const uid = p => p + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);

  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* sem storage */ } }
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.employees && s.shifts && s.rules) {
        s.grid = s.grid || {};
        // migra versões antigas: completa as regras novas (regime de transição, feriados etc.)
        s.rules = Object.assign(JSON.parse(JSON.stringify(E.DEFAULT_RULES)), s.rules);
        if (!Array.isArray(s.rules.transicao) || !s.rules.transicao.length) s.rules.transicao = JSON.parse(JSON.stringify(E.TRANSICAO_PADRAO));
        if (!Array.isArray(s.rules.feriados)) s.rules.feriados = [];
        return s;
      }
    } catch (e) { /* ignora */ }
    return null;
  }
  function todayISO() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  let toastT;
  function toast(msg, ms) {
    const t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(() => { t.hidden = true; }, ms || 4500);
  }

  /* ---------- cálculo da visão ---------- */
  function compute() {
    const ctx = E.makeCtx({ rules: state.rules, shifts: state.shifts, employees: state.employees, start: state.start, weeks: state.weeks });
    const rows = E.buildRows(ctx, state.grid);
    const ev = E.evaluate(ctx, rows);
    const byCell = {};
    ev.violations.forEach((v, i) => {
      v.i = i;
      if (v.empId) v.dates.forEach(d => { (byCell[v.empId + '|' + d] = byCell[v.empId + '|' + d] || []).push(v); });
    });
    const byEmp = {};
    ev.violations.forEach(v => {
      if (!v.empId) return;
      const b = byEmp[v.empId] = byEmp[v.empId] || { erro: 0, aviso: 0 };
      b[v.sev]++;
    });
    let empties = 0;
    ctx.employees.forEach(e => { for (let i = E.PAD; i < E.PAD + ctx.N; i++) if (!rows[e.id][i]) empties++; });
    view = { ctx, rows, ev, byCell, byEmp, cov: E.coverageStats(ctx, rows), empties, total: ctx.employees.length * ctx.N };
  }

  function refresh() { compute(); renderAll(); save(); }

  /* ---------- render ---------- */
  function renderAll() { renderPeriod(); renderBanner(); renderGrid(); renderAlerts(); }

  function renderPeriod() {
    const c = view.ctx, end = E.addDays(c.start, c.N - 1);
    $('#periodLabel').textContent = E.fmtDM(c.start) + ' a ' + E.fmtDM(end) + ' de ' + end.slice(0, 4);
  }

  function regimeText() {
    return E.regimesDoPeriodo(view.ctx).map(r =>
      r.maxHorasSemana + 'h e ' + r.minFolgas + ' folga' + (r.minFolgas === 1 ? '' : 's') + ' por semana' +
      (r.ate && !r.de ? ' (até ' + E.fmtBR(r.ate) + ')' : r.de && !r.ate ? ' (desde ' + E.fmtBR(r.de) + ')' : r.de ? ' (' + E.fmtBR(r.de) + ' a ' + E.fmtBR(r.ate) + ')' : '')
    ).join(' → ') + (state.rules.vigenciaConfirmada ? '' : ' — confirme a sua convenção coletiva');
  }

  function renderBanner() {
    const b = $('#banner'), ev = view.ev;
    let cls, html;
    const attn = ev.warnings ? ' <small>· ' + ev.warnings + ' ponto' + (ev.warnings > 1 ? 's' : '') + ' de atenção (cobertura ou folga fixa)</small>' : '';
    if (!view.ctx.employees.length) {
      cls = 'info'; html = 'Cadastre sua equipe no botão <b>Equipe</b> para começar.';
    } else if (view.empties === view.total) {
      cls = 'info'; html = 'Este período ainda não tem escala. <small>Clique em “Montar escala com IA”.</small>';
    } else if (ev.status === 'invalido') {
      cls = 'bad';
      html = '⚠ INVÁLIDA: ' + ev.errors + ' ponto' + (ev.errors > 1 ? 's' : '') + ' fora da regra <small>— veja os alertas ao lado ou clique em “Corrigir problemas”.</small>' + attn;
    } else if (ev.status === 'pendente') {
      cls = 'pend';
      html = '⏳ Sem violações nas regras configuradas — <b>PENDENTE de confirmação normativa</b> <small>· confirme que revisou a sua convenção coletiva em “Regras” antes de tratar a escala como válida.</small>' + attn;
    } else {
      cls = ev.warnings ? 'warn' : 'ok';
      html = '✓ Escala dentro das regras configuradas <small>· vigência confirmada por você · ' + view.ctx.employees.length + ' funcionários · ' + view.ctx.N + ' dias</small>' + attn;
    }
    if (view.empties && view.empties !== view.total) html += ' <small>· ' + view.empties + ' dia(s) sem definição</small>';
    if (ev.holidayWarnings) html += ' <small>· ' + ev.holidayWarnings + ' trabalho(s) em feriado para conferir</small>';
    if (view.empties !== view.total && view.ctx.employees.length) html += '<small class="regime">Regime no período: ' + regimeText() + '</small>';
    b.className = 'banner ' + cls;
    b.innerHTML = html;
  }

  function cellHTML(e, i) {
    const c = view.ctx, date = c.dates[i], code = view.rows[e.id][i];
    const s = code && code !== 'F' ? c.shiftMap[code] : null;
    const vs = view.byCell[e.id + '|' + date] || [];
    const bad = vs.some(v => v.sev === 'erro');
    const warn = !bad && vs.length > 0;
    const dow = c.dows[i];
    const cls = ['cell', s ? 'work' : (code === 'F' ? 'off' : 'empty'), bad ? 'bad' : '', warn ? 'warn' : '',
      dow === 0 ? 'sun' : '', dow === 1 ? 'wk-start' : ''].join(' ');
    let style = '', inner, what;
    if (s) {
      const pal = PAL[Math.max(0, state.shifts.findIndex(x => x.id === s.id)) % PAL.length];
      style = ' style="--bg-c:' + pal[0] + ';--fg-c:' + pal[1] + '"';
      inner = '<i>' + esc(letter(s)) + '</i><small>' + fmtT(s.start) + '–' + fmtT(s.end) + '</small>';
      what = s.name + ' ' + s.start + '–' + s.end + ' (' + E.fmtH(s.netH) + ')';
    } else if (code === 'F') { inner = '<small>Folga</small>'; what = 'Folga'; }
    else { inner = '<small>—</small>'; what = 'Sem definição'; }
    let title = e.name + ' · ' + E.DOW_SHORT[dow] + ' ' + E.fmtDM(date) + '\n' + what;
    vs.forEach(v => { title += '\n' + (v.sev === 'erro' ? '✖ ' : '▲ ') + v.msg; });
    return '<td class="' + cls + '"' + style + ' data-emp="' + e.id + '" data-date="' + date + '" title="' + esc(title) + '"><div>' + inner + '</div></td>';
  }

  function renderGrid() {
    const wrap = $('#gridWrap'), st = wrap.scrollTop, sl = wrap.scrollLeft;
    const c = view.ctx, P = E.PAD;
    let h = '<table class="grid"><thead><tr><th class="name" rowspan="2">Equipe</th>';
    for (let w = 0; w < c.weeks; w++) {
      h += '<th class="wk" colspan="7">Semana ' + (w + 1) + ' · ' + E.fmtDM(c.dates[P + w * 7]) + ' – ' + E.fmtDM(c.dates[P + w * 7 + 6]) + '</th>';
    }
    h += '</tr><tr>';
    for (let d = 0; d < c.N; d++) {
      const i = P + d, dow = c.dows[i];
      h += '<th class="day ' + (dow === 0 ? 'sun ' : '') + (dow === 1 ? 'wk-start' : '') + '" data-date="' + c.dates[i] + '"><span>' + E.DOW_SHORT[dow] + '</span><b>' + c.dates[i].slice(8) + '</b></th>';
    }
    h += '</tr></thead><tbody>';
    c.employees.forEach(e => {
      const b = view.byEmp[e.id];
      const badge = b ? (b.erro ? '<span class="badge" title="Pontos fora da regra">' + b.erro + '</span>' : '<span class="badge w" title="Pontos de atenção">' + b.aviso + '</span>') : '';
      h += '<tr><th class="name"><div class="who"><div class="avatar" style="background:hsl(' + hue(e.id + e.name) + ' 55% 45%)">' + esc(initials(e.name)) + '</div><div class="who-t"><b>' + esc(e.name) + '</b><small>' + esc(e.role || '') + '</small></div>' + badge + '</div></th>';
      for (let d = 0; d < c.N; d++) h += cellHTML(e, P + d);
      h += '</tr>';
    });
    h += '</tbody><tfoot>';
    const covShifts = c.shifts.filter(s => s.min > 0);
    covShifts.forEach((s, k) => {
      h += '<tr><th class="name">' + esc(s.name) + ' <small>(mín. ' + s.min + ')</small></th>';
      view.cov.forEach(p => {
        const n = p.by[s.id];
        h += '<td class="' + (n < s.min ? 'low' : '') + (p.dow === 1 ? ' wk-start' : '') + '" data-cov="' + p.date + '">' + n + '</td>';
      });
      h += '</tr>';
    });
    h += '<tr><th class="name">Total no dia</th>';
    view.cov.forEach(p => { h += '<td' + (p.dow === 1 ? ' class="wk-start"' : '') + ' data-cov="' + p.date + '">' + p.total + '</td>'; });
    h += '</tr></tfoot></table>';
    wrap.innerHTML = h;
    wrap.scrollTop = st; wrap.scrollLeft = sl;
  }

  function renderAlerts() {
    const box = $('#alerts'), vs = view.ev.violations;
    if (!vs.length) {
      box.innerHTML = '<div class="empty-state"><div class="big">✓</div><b>Tudo certo</b><p>Nenhuma regra quebrada. Se você mexer em alguém e sair da regra, o aviso aparece aqui na hora.</p></div>';
      return;
    }
    const name = id => { const e = view.ctx.employees.find(x => x.id === id); return e ? e.name : 'Equipe'; };
    const item = v => '<div class="alert ' + v.sev + '" data-i="' + v.i + '"><div class="a-top"><b>' + esc(v.empId ? name(v.empId) : 'Cobertura da loja') +
      '</b><span class="tag">' + esc(E.TYPE_LABEL[v.type] || v.type) + '</span></div><p>' + esc(v.msg) +
      '</p><small class="src">Base: ' + esc(v.src) + '</small><button class="btn small" data-fix="' + v.i + '">✦ Corrigir com IA</button></div>';
    const errs = vs.filter(v => v.sev === 'erro'), warns = vs.filter(v => v.sev !== 'erro');
    let h = '';
    if (errs.length) h += '<h3>Fora da regra (' + errs.length + ')</h3>' + errs.map(item).join('');
    if (warns.length) h += '<h3>Atenção (' + warns.length + ')</h3>' + warns.map(item).join('');
    box.innerHTML = h;
  }

  function flash(v) {
    document.querySelectorAll('.flash').forEach(x => x.classList.remove('flash'));
    let els = [];
    if (v.empId) v.dates.forEach(d => { const el = document.querySelector('td.cell[data-emp="' + v.empId + '"][data-date="' + d + '"]'); if (el) els.push(el); });
    else v.dates.forEach(d => { document.querySelectorAll('th.day[data-date="' + d + '"], td[data-cov="' + d + '"]').forEach(el => els.push(el)); });
    if (!els.length) return;
    els.forEach(el => el.classList.add('flash'));
    els[0].scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    setTimeout(() => els.forEach(el => el.classList.remove('flash')), 1600);
  }

  /* ---------- edição de célula ---------- */
  function setCell(empId, date, code) {
    state.grid[empId] = state.grid[empId] || {};
    if (code == null) delete state.grid[empId][date]; else state.grid[empId][date] = code;
    refresh();
  }

  function openMenu(td) {
    const m = $('#menu');
    menuCtx = { emp: td.dataset.emp, date: td.dataset.date };
    let h = '';
    state.shifts.forEach((s, i) => {
      const sh = view.ctx.shiftMap[s.id];
      const pal = PAL[i % PAL.length];
      h += '<button data-code="' + s.id + '"><span class="chip" style="background:' + pal[0] + ';color:' + pal[1] + '">' + esc(letter(s)) + '</span>' + esc(s.name) +
        '<small>' + fmtT(s.start) + '–' + fmtT(s.end) + ' · ' + (i < 9 ? '[' + (i + 1) + '] ' : '') + E.fmtH(sh.netH) + '</small></button>';
    });
    h += '<button data-code="F"><span class="chip" style="background:var(--off-bg);color:var(--off-fg)">F</span>Folga<small>[F]</small></button><hr>' +
      '<button data-code=""><span class="chip" style="background:transparent;border:1px dashed var(--line)">–</span>Limpar<small>[Del]</small></button>';
    m.innerHTML = h;
    m.hidden = false;
    const r = td.getBoundingClientRect(), mw = m.offsetWidth, mh = m.offsetHeight;
    m.style.left = Math.max(8, Math.min(r.left, window.innerWidth - mw - 8)) + 'px';
    m.style.top = (r.bottom + mh + 8 > window.innerHeight ? Math.max(8, r.top - mh - 4) : r.bottom + 4) + 'px';
  }
  function closeMenu() { $('#menu').hidden = true; menuCtx = null; }

  /* ---------- carregando / IA ---------- */
  async function withBusy(title, fn) {
    const t0 = Date.now();
    $('#busy').hidden = false;
    $('#busyTitle').textContent = title;
    const bar = $('#busyBar'), step = $('#busyStep');
    const prog = p => {
      bar.style.width = Math.round(p * 100) + '%';
      step.textContent = p < .2 ? 'Lendo as regras da escala 5×2…' : p < .5 ? 'Distribuindo as folgas…' : p < .8 ? 'Equilibrando a cobertura de cada turno…' : 'Validando cada funcionário…';
    };
    prog(0);
    try {
      const res = await fn(prog);
      const rest = 700 - (Date.now() - t0);
      if (rest > 0) { prog(1); await sleep(rest); }
      return res;
    } finally { $('#busy').hidden = true; }
  }

  function applyRows(rows, empIds) {
    const c = view.ctx;
    empIds.forEach(id => {
      state.grid[id] = state.grid[id] || {};
      for (let i = E.PAD; i < E.PAD + c.N; i++) {
        const code = rows[id][i], d = c.dates[i];
        if (code) state.grid[id][d] = code; else delete state.grid[id][d];
      }
    });
  }

  const score = ev => ev.errors * 1000 + ev.warnings * 100;

  async function doGenerate(silentConfirm) {
    if (!state.employees.length) { toast('Cadastre a equipe primeiro (botão Equipe).'); return; }
    if (!silentConfirm && view.empties < view.total && !confirm('Este período já tem escala. A IA vai refazer tudo (mudanças manuais serão perdidas). Continuar?')) return;
    const t0 = Date.now();
    const res = await withBusy('A IA está montando a escala…', prog => E.generate(view.ctx, view.rows, { onProgress: prog }));
    applyRows(res.rows, state.employees.map(e => e.id));
    refresh();
    const ev = view.ev, secs = ((Date.now() - t0) / 1000).toFixed(1).replace('.', ',');
    toast(ev.errors + ev.warnings === 0
      ? '✓ Escala pronta em ' + secs + ' s — nenhuma regra quebrada.' + (ev.status === 'pendente' ? ' Status: pendente de confirmação normativa.' : '')
      : 'Escala montada, mas restam ' + (ev.errors + ev.warnings) + ' pontos. Talvez a equipe seja pequena para a cobertura mínima ou as regras estejam muito apertadas.', 7000);
  }

  async function doFix(v, extraMutable) {
    if (!view.ev.violations.length) { toast('✓ Nada para corrigir.'); return; }
    const mutable = extraMutable || (v && v.empId ? [v.empId] : null);
    const before = view.ev;
    // até 3 tentativas com sementes diferentes; para assim que zerar
    const res = await withBusy('A IA está corrigindo…', async prog => {
      let best = null;
      for (let t = 0; t < 3; t++) {
        const r = await E.optimize(view.ctx, view.rows, { mutable, penalty: 20, iterations: 12000, T0: 10,
          onProgress: p => prog((t + p) / 3) });
        const ev = E.evaluate(view.ctx, r.rows, true), sc = score(ev);
        if (!best || sc < best.sc) best = { rows: r.rows, sc };
        if (sc === 0) break;
      }
      return best;
    });
    const after = E.evaluate(view.ctx, res.rows, true);
    if (score(after) >= score(before)) {
      toast('Não achei uma correção automática sem quebrar outra regra. Tente trocar o turno manualmente ou revise as Regras.', 7000);
      return;
    }
    applyRows(res.rows, mutable || state.employees.map(e => e.id));
    refresh();
    toast(view.ev.errors + view.ev.warnings === 0
      ? '✓ Corrigido — escala dentro das regras.'
      : 'Melhorou: de ' + (before.errors + before.warnings) + ' para ' + (view.ev.errors + view.ev.warnings) + ' pontos. Os que restam precisam de decisão sua.', 6000);
  }

  /* ---------- pedidos em texto ---------- */
  const DAYS = [['domingo', 0], ['segunda', 1], ['terca', 2], ['quarta', 3], ['quinta', 4], ['sexta', 5], ['sabado', 6]];

  function parseRequest(text) {
    const acts = [], unknown = [];
    norm(text).split(/[;\n.]+/).map(s => s.trim()).filter(Boolean).forEach(cl => {
      const emps = state.employees.filter(e => {
        const n = norm(e.name).trim(), first = n.split(/\s+/)[0];
        return new RegExp('\\b' + first.replace(/[^a-z0-9]/g, '') + '\\b').test(cl) || cl.indexOf(n) >= 0;
      });
      if (!emps.length) { unknown.push(cl); return; }
      const days = [];
      DAYS.forEach(p => { if (new RegExp('\\b' + p[0]).test(cl) && days.indexOf(p[1]) < 0) days.push(p[1]); });
      if (/(fim|fins|final|finais) de semana/.test(cl)) [6, 0].forEach(d => { if (days.indexOf(d) < 0) days.push(d); });
      const sh = state.shifts.find(s => new RegExp('\\b' + norm(s.name).replace(/[^a-z0-9 ]/g, '')).test(cl));
      const clear = /(sem restricao|volta ao normal|remov|tira|tirar|limpar|libera|qualquer turno|qualquer horario)/.test(cl);
      const off = /(folg|nao trabalh|nao pode|nao vem|descans|livre)/.test(cl);
      const only = /(so de|somente|apenas|sempre|prefer|fixo|turno)/.test(cl);
      let done = false;
      emps.forEach(e => {
        if (clear) {
          if (days.length) acts.push({ id: e.id, kind: 'rmdays', days });
          else if (sh) acts.push({ id: e.id, kind: 'turno', value: '' });
          else acts.push({ id: e.id, kind: 'reset' });
          done = true;
        } else {
          if (days.length && off) { acts.push({ id: e.id, kind: 'days', days }); done = true; }
          if (sh && (only || !days.length)) { acts.push({ id: e.id, kind: 'turno', value: sh.id }); done = true; }
        }
      });
      if (!done) unknown.push(cl);
    });
    return { acts, unknown };
  }

  async function doAsk(text) {
    const { acts, unknown } = parseRequest(text);
    if (!acts.length) {
      toast('Não entendi esse pedido. Tente: “Ana folga sábado”, “Diego só de tarde”, “Carla não trabalha domingo”.', 8000);
      return;
    }
    const said = [], touched = [];
    acts.forEach(a => {
      const e = state.employees.find(x => x.id === a.id);
      e.folgaFixa = e.folgaFixa || [];
      if (a.kind === 'days') { a.days.forEach(d => { if (e.folgaFixa.indexOf(d) < 0) e.folgaFixa.push(d); }); said.push(e.name.split(' ')[0] + ': folga fixa ' + a.days.map(d => E.DOW_LONG[d]).join(' e ')); }
      if (a.kind === 'rmdays') { e.folgaFixa = e.folgaFixa.filter(d => a.days.indexOf(d) < 0); said.push(e.name.split(' ')[0] + ': removi a folga fixa de ' + a.days.map(d => E.DOW_LONG[d]).join(' e ')); }
      if (a.kind === 'turno') { e.turno = a.value; said.push(e.name.split(' ')[0] + (a.value ? ': só no turno ' + state.shifts.find(s => s.id === a.value).name : ': sem turno fixo')); }
      if (a.kind === 'reset') { e.folgaFixa = []; e.turno = ''; said.push(e.name.split(' ')[0] + ': sem restrições'); }
      if (touched.indexOf(e.id) < 0) touched.push(e.id);
    });
    save();
    compute();
    const res = await withBusy('A IA está aplicando seu pedido…', prog =>
      E.optimize(view.ctx, view.rows, { penalty: 3, iterations: 16000, T0: 12, onProgress: prog }));
    applyRows(res.rows, state.employees.map(e => e.id));
    refresh();
    toast('Entendi — ' + said.join('; ') + '. Escala ajustada.' + (unknown.length ? ' (Não entendi: “' + unknown.join('”, “') + '”.)' : ''), 8000);
  }

  /* ---------- diálogos ---------- */
  function openDlg(id) { const d = $(id); if (!d.open) d.showModal(); }

  function renderTeam() {
    const d = $('#dlgTeam');
    let h = '<div class="dlg-h"><h2>Equipe</h2><button class="icon-btn" data-close aria-label="Fechar">✕</button></div><div class="dlg-b">' +
      '<p class="sub">Cadastre as pessoas e, se quiser, o turno preferido e as folgas fixas. A IA respeita isso ao montar a escala.</p>';
    state.employees.forEach(e => {
      h += '<div class="trow" data-id="' + e.id + '">' +
        '<input class="in" data-f="name" value="' + esc(e.name) + '" placeholder="Nome">' +
        '<input class="in" data-f="role" value="' + esc(e.role || '') + '" placeholder="Função">' +
        '<select class="in" data-f="turno"><option value="">Qualquer turno</option>' +
        state.shifts.map(s => '<option value="' + s.id + '"' + (e.turno === s.id ? ' selected' : '') + '>' + esc(s.name) + '</option>').join('') + '</select>' +
        '<button class="btn small danger" data-del>Remover</button>' +
        '<div class="nums">' +
        '<label class="sf"><span class="lab">Salário mensal (R$)</span><input class="in" type="number" min="0" step="0.01" data-f="salario" value="' + esc(e.salario == null ? '' : e.salario) + '"></label>' +
        '<label class="sf"><span class="lab">Jornada contratual (h/sem)</span><input class="in" type="number" min="0" max="44" step="0.5" data-f="horasContrato" placeholder="limite do regime" value="' + esc(e.horasContrato == null ? '' : e.horasContrato) + '"></label>' +
        '<label class="sf"><span class="lab">Saldo do banco (h)</span><input class="in" type="number" min="0" step="0.5" data-f="saldoBanco" value="' + esc(e.saldoBanco || 0) + '"></label></div>' +
        '<div class="nums">' +
        '<label class="sf"><span class="lab">Sexo (só para o art. 386 da CLT)</span><select class="in" data-f="sexo"><option value="">Não informado</option><option value="F"' + (e.sexo === 'F' ? ' selected' : '') + '>Feminino</option><option value="M"' + (e.sexo === 'M' ? ' selected' : '') + '>Masculino</option></select></label>' +
        '<label class="sf"><span class="lab">Data de nascimento (menor de 18)</span><input class="in" type="date" data-f="nascimento" value="' + esc(e.nascimento || '') + '"></label>' +
        '<label class="check inline"><input type="checkbox" data-aprendiz' + (e.aprendiz ? ' checked' : '') + '><span>Aprendiz (até 6h/dia)</span></label>' +
        '<label class="check inline"><input type="checkbox" data-fund' + (e.aprendizFundamental ? ' checked' : '') + '><span>Aprendiz com ensino fundamental completo (até 8h)</span></label></div>' +
        '<div class="chips"><span>Folga fixa:</span>' +
        [1, 2, 3, 4, 5, 6, 0].map(n => '<button type="button" class="chip-d' + ((e.folgaFixa || []).indexOf(n) >= 0 ? ' on' : '') + '" data-dow="' + n + '">' + E.DOW_SHORT[n] + '</button>').join('') +
        '</div><label class="check inline"><input type="checkbox" data-quinz' + (e.domingoQuinzenal ? ' checked' : '') + '><span>Revezamento dominical quinzenal — domingo livre a cada 2 (CLT art. 386, ex.: mulheres)</span></label></div>';
    });
    h += '<div class="dlg-f"><button class="btn" data-add>+ Adicionar funcionário</button><button class="btn primary" data-close>Concluído</button></div></div>';
    d.innerHTML = h;
  }

  function renderHours() {
    const d = $('#dlgHours'), c = view.ctx, r = state.rules;
    const brl = v => v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const sm = E.summary(c, view.rows);
    let h = '<div class="dlg-h"><h2>Horas e custo</h2><button class="icon-btn" data-close aria-label="Fechar">✕</button></div><div class="dlg-b">';
    if (view.empties === view.total) {
      h += '<p class="sub">Monte a escala deste período para ver as horas e o custo.</p></div>';
      d.innerHTML = h; return;
    }
    const modo = r.extrasModo === 'banco'
      ? 'lançadas no banco de horas (prazo: ' + ({ mes: 'mesmo mês', seis: 'até 6 meses', ano: 'até 1 ano' }[r.bancoPrazo]) + ')'
      : 'pagas na folha com adicional de ' + r.adicionalHE + '%';
    h += '<p class="sub">Horas líquidas escaladas por semana (já sem intervalo). Horas extras: ' + modo + '.' +
      (r.permitirExtras ? '' : ' Horas extras planejadas estão desligadas: passar do limite aparece como erro.') + '</p>' +
      '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Funcionário</th><th title="Teto do regime ou jornada contratual, se menor">Limite/sem</th>';
    for (let w = 0; w < c.weeks; w++) h += '<th title="' + E.fmtDM(c.dates[E.PAD + w * 7]) + ' a ' + E.fmtDM(c.dates[E.PAD + w * 7 + 6]) + '">S' + (w + 1) + '</th>';
    h += '<th>Total</th><th>Extras</th><th>Banco (início → fim)</th><th>Valor-hora</th><th>Extras a pagar</th></tr></thead><tbody>';
    sm.employees.forEach(x => {
      h += '<tr><td class="l"><b>' + esc(x.emp.name) + '</b><small>' + esc(x.emp.role || '') + '</small></td><td>' + E.fmtH(x.stats[0].carga) + '</td>';
      x.stats.forEach(s => { h += '<td class="' + (s.extras > 0 ? 'over' : '') + '" title="' + (s.extras > 0 ? 'Acima do limite de ' + E.fmtH(s.carga) : 'Limite: ' + E.fmtH(s.carga)) + '">' + E.fmtH(s.hours) + '</td>'; });
      h += '<td><b>' + E.fmtH(x.total) + '</b></td><td class="' + (x.extras > 0 ? 'over' : '') + '">' + (x.extras > 0 ? E.fmtH(x.extras) : '—') + '</td>' +
        '<td>' + (r.extrasModo === 'banco' || x.bancoInicial > 0 ? E.fmtH(x.bancoInicial) + ' → ' + E.fmtH(x.bancoFinal) : '—') + '</td>' +
        '<td title="Salário ÷ divisor ' + x.divisor + '">' + brl(x.valorHora) + '</td>' +
        '<td>' + (x.salario == null ? '—' : r.extrasModo === 'banco' ? (x.extrasNoBanco > 0 ? 'no banco' : '—') : x.extras > 0 ? brl(x.extrasValor) : '—') + '</td></tr>';
    });
    h += '</tbody><tfoot><tr><td class="l"><b>Equipe</b></td><td></td>' + '<td colspan="' + c.weeks + '"></td>' +
      '<td><b>' + E.fmtH(sm.totalHoras) + '</b></td><td>' + (sm.totalExtras > 0 ? E.fmtH(sm.totalExtras) : '—') + '</td><td></td><td></td><td><b>' +
      (r.extrasModo === 'banco' ? '—' : brl(sm.totalExtrasValor)) + '</b></td></tr></tfoot></table></div>' +
      '<div class="notice slim"><b>Estimativa.</b> Valor-hora = salário ÷ divisor do regime (220, 210 ou 200); hora extra = valor-hora × (1 + adicional). ' +
      'Não inclui reflexos (DSR, férias, 13º), encargos nem adicionais. O salário cadastrado <b>não é reduzido</b> pela diminuição da jornada: ' +
      'por isso o valor-hora sobe (ex.: R$ 2.000 ÷ 220 = R$ 9,09; ÷ 200 = R$ 10,00). Os divisores dependem da confirmação da vigência.</div>' +
      '<div class="dlg-f"><span></span><button class="btn primary" data-close>Concluído</button></div></div>';
    d.innerHTML = h;
  }

  function renderRules() {
    const d = $('#dlgRules');
    let h = '<div class="dlg-h"><h2>Regras da escala</h2><button class="icon-btn" data-close aria-label="Fechar">✕</button></div><div class="dlg-b">' +
      '<p class="sub">O sistema revalida a escala assim que você muda qualquer valor. Confirme tudo com seu contador e com a convenção coletiva da categoria.</p>' +
      '<div class="sec first">Regime de transição da 5×2 <span class="locked">EC 141/2026</span></div>' +
      '<div class="notice">Base: <b>EC 141/2026</b> (texto no Planalto, art. 6º): teto de 42h e 2 repousos a partir de 16/12/2026, e teto de 40h a partir de 16/12/2027. Ainda estão em aberto a liminar do STF (aguarda referendo) e o ato do MTE sobre a distribuição das folgas. A regra vale pela <b>data de cada dia</b>; na semana da virada vale o limite mais rígido. Enquanto você não confirmar que revisou a convenção coletiva da sua categoria, o resultado fica <b>pendente</b>, nunca “válido”.</div>';
    state.rules.transicao.forEach((r, i) => {
      h += '<div class="trrow" data-tr="' + i + '">' + TR_FIELDS.map(f =>
        '<label class="sf"><span class="lab">' + f.label + '</span><input class="in" type="' + f.type + '" data-trf="' + f.f + '" value="' + esc(r[f.f] == null ? '' : r[f.f]) + '"' +
        (f.type === 'number' ? ' min="' + f.min + '" max="' + f.max + '"' : '') + '></label>').join('') + '</div>';
    });
    h += '<label class="check big"><input type="checkbox" data-flag="vigenciaConfirmada"' + (state.rules.vigenciaConfirmada ? ' checked' : '') + '>' +
      '<span><b>Revisei a EC 141/2026 e a convenção coletiva da minha categoria</b><small>Só marque depois de conferir. Sem isso, a escala fica “pendente” e nunca é tratada como válida.</small></span></label>' +
      '<div class="sec">Regras gerais</div>';
    RULE_FIELDS.forEach(f => {
      h += '<div class="field"><label>' + f.label + '</label>' +
        '<input type="number" data-rule="' + f.k + '" min="' + f.min + '" max="' + f.max + '" value="' + state.rules[f.k] + '"><small>' + f.hint + '</small></div>';
    });
    FLAGS.forEach(f => {
      h += '<label class="check"><input type="checkbox" data-flag="' + f.k + '"' + (state.rules[f.k] ? ' checked' : '') + '><span>' + f.label + '<small>' + f.hint + '</small></span></label>';
    });
    const opt = (v, cur, txt) => '<option value="' + v + '"' + (cur === v ? ' selected' : '') + '>' + txt + '</option>';
    h += '<div class="sec">Horas extras e banco de horas</div>' +
      '<label class="check"><input type="checkbox" data-flag="permitirExtras"' + (state.rules.permitirExtras ? ' checked' : '') + '><span>Permitir horas extras planejadas na escala' +
      '<small>Sem isso, passar do limite semanal é erro. Pagar extras ou usar banco de horas não dispensa os repousos: as folgas continuam obrigatórias.</small></span></label>';
    HE_FIELDS.forEach(f => {
      h += '<div class="field"><label>' + f.label + '</label><input type="number" data-rule="' + f.k + '" min="' + f.min + '" max="' + f.max + '" value="' + state.rules[f.k] + '"><small>' + f.hint + '</small></div>';
    });
    h += '<div class="field wide"><label>Como tratar as horas extras</label><select class="in" data-sel="extrasModo">' +
      opt('pagar', state.rules.extrasModo, 'Pagar na folha') + opt('banco', state.rules.extrasModo, 'Lançar no banco de horas') +
      '</select><small>No banco, a IA compensa o saldo em semanas abaixo da carga e avisa quando passa do prazo.</small></div>' +
      '<div class="field wide"><label>Prazo para compensar o banco</label><select class="in" data-sel="bancoPrazo">' +
      opt('mes', state.rules.bancoPrazo, 'Mesmo mês') + opt('seis', state.rules.bancoPrazo, 'Até 6 meses') + opt('ano', state.rules.bancoPrazo, 'Até 1 ano') +
      '</select><small>Mesmo mês: acordo individual, tácito ou escrito · 6 meses: acordo individual escrito · 1 ano: acordo ou convenção coletiva.</small></div>';
    h += '<div class="sec">Feriados</div><div class="field wide"><label>Tipo de atividade</label><select class="in" data-sel="atividade">' +
      opt('comercio', state.rules.atividade, 'Comércio em geral') + opt('autorizada', state.rules.atividade, 'Atividade com autorização permanente em feriados') +
      opt('industria', state.rules.atividade, 'Indústria') + opt('servicos', state.rules.atividade, 'Serviços') + opt('outra', state.rules.atividade, 'Outra') +
      '</select><small>No comércio em geral, trabalhar em feriado exige convenção coletiva (Portaria MTE 1.316/2026) e respeitar a lei municipal.</small></div>' +
      '<label class="check"><input type="checkbox" data-flag="cctFeriados"' + (state.rules.cctFeriados ? ' checked' : '') + '><span>Minha convenção coletiva autoriza trabalho em feriados<small>Sem isso, no comércio, feriado trabalhado é erro e a IA deixa a cobertura em déficit em vez de violar a regra.</small></span></label>' +
      '<p class="sub">Trabalho em feriado: confirme a autorização da atividade, a lei municipal e a convenção (pagamento em dobro ou folga compensatória).</p><div class="hols">' +
      state.rules.feriados.map(d => '<span class="hol">' + E.fmtBR(d) + ' <button type="button" data-delhol="' + d + '" aria-label="Remover">✕</button></span>').join('') +
      '<input class="in" type="date" id="holInput"><button class="btn small" data-addhol>+ Adicionar</button></div>';
    h += '<div class="sec">Turnos e cobertura</div><div class="shiftrow shifthead"><span>Nome</span><span>Início</span><span>Fim</span><span>Intervalo (min)</span><span>Mín. pessoas/dia</span><span></span></div>';
    state.shifts.forEach(s => {
      h += '<div class="shiftrow" data-sid="' + s.id + '">' +
        '<label class="sf sf-name"><span>Nome</span><input class="in" data-sf="name" value="' + esc(s.name) + '"></label>' +
        '<label class="sf"><span>Início</span><input class="in" type="time" data-sf="start" value="' + s.start + '"></label>' +
        '<label class="sf"><span>Fim</span><input class="in" type="time" data-sf="end" value="' + s.end + '"></label>' +
        '<label class="sf"><span>Intervalo (min)</span><input class="in" type="number" min="0" max="240" data-sf="brk" value="' + s.brk + '"></label>' +
        '<label class="sf"><span>Mín. pessoas/dia</span><input class="in" type="number" min="0" max="50" data-sf="min" value="' + s.min + '"></label>' +
        '<button class="btn small danger" data-delshift>✕</button></div>';
    });
    h += '<div class="dlg-f"><div><button class="btn" data-addshift>+ Novo turno</button> <button class="btn danger" data-reset>Restaurar exemplo</button></div><button class="btn primary" data-close>Concluído</button></div></div>';
    d.innerHTML = h;
  }

  function wireDialogs() {
    ['#dlgTeam', '#dlgRules', '#dlgHours'].forEach(id => {
      const d = $(id);
      d.addEventListener('click', e => { if (e.target.closest('[data-close]') || e.target === d) d.close(); });
      d.addEventListener('close', () => refresh());
    });

    const team = $('#dlgTeam');
    team.addEventListener('input', e => {
      const row = e.target.closest('.trow'); if (!row) return;
      const emp = state.employees.find(x => x.id === row.dataset.id), f = e.target.dataset.f;
      if (emp && (f === 'name' || f === 'role')) { emp[f] = e.target.value; refresh(); }
      if (emp && (f === 'salario' || f === 'horasContrato' || f === 'saldoBanco')) {
        const v = parseFloat(e.target.value);
        emp[f] = isNaN(v) ? (f === 'saldoBanco' ? 0 : '') : Math.max(0, v);
        refresh();
      }
    });
    team.addEventListener('change', e => {
      const row = e.target.closest('.trow'); if (!row) return;
      const emp = state.employees.find(x => x.id === row.dataset.id);
      if (emp && e.target.dataset.f === 'turno') { emp.turno = e.target.value; refresh(); }
      if (emp && e.target.hasAttribute('data-quinz')) { emp.domingoQuinzenal = e.target.checked; refresh(); }
      if (emp && e.target.hasAttribute('data-aprendiz')) { emp.aprendiz = e.target.checked; refresh(); }
      if (emp && e.target.hasAttribute('data-fund')) { emp.aprendizFundamental = e.target.checked; refresh(); }
      if (emp && e.target.dataset.f === 'sexo') { emp.sexo = e.target.value; refresh(); }
      if (emp && e.target.dataset.f === 'nascimento') { emp.nascimento = e.target.value; refresh(); }
    });
    team.addEventListener('click', e => {
      const row = e.target.closest('.trow');
      const emp = row && state.employees.find(x => x.id === row.dataset.id);
      if (e.target.closest('[data-dow]') && emp) {
        const n = +e.target.closest('[data-dow]').dataset.dow;
        emp.folgaFixa = emp.folgaFixa || [];
        const k = emp.folgaFixa.indexOf(n);
        if (k >= 0) emp.folgaFixa.splice(k, 1); else emp.folgaFixa.push(n);
        e.target.closest('[data-dow]').classList.toggle('on'); refresh();
      } else if (e.target.closest('[data-del]') && emp) {
        state.employees = state.employees.filter(x => x !== emp); delete state.grid[emp.id];
        renderTeam(); refresh();
      } else if (e.target.closest('[data-add]')) {
        state.employees.push({ id: uid('e'), name: 'Novo funcionário', role: '', turno: '', folgaFixa: [] });
        renderTeam(); refresh();
        const ins = team.querySelectorAll('.trow:last-of-type [data-f="name"]'); if (ins.length) { ins[0].focus(); ins[0].select(); }
      }
    });

    const rules = $('#dlgRules');
    rules.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset.rule) {
        const f = RULE_FIELDS.concat(HE_FIELDS).find(x => x.k === t.dataset.rule);
        let v = Math.round(+t.value);
        if (isNaN(v)) v = E.DEFAULT_RULES[f.k];
        v = Math.max(f.min, Math.min(f.max, v));
        t.value = v; state.rules[f.k] = v; refresh();
      } else if (t.dataset.flag) {
        state.rules[t.dataset.flag] = t.checked; refresh();
      } else if (t.dataset.sel) {
        state.rules[t.dataset.sel] = t.value; refresh();
      } else if (t.dataset.trf) {
        const idx = +t.closest('.trrow').dataset.tr, f = TR_FIELDS.find(x => x.f === t.dataset.trf), r = state.rules.transicao[idx];
        if (f.type === 'date') r[f.f] = t.value || '';
        else {
          let v = Math.round(+t.value);
          if (isNaN(v)) v = E.TRANSICAO_PADRAO[idx] ? E.TRANSICAO_PADRAO[idx][f.f] : f.min;
          v = Math.max(f.min, Math.min(f.max, v)); t.value = v; r[f.f] = v;
        }
        refresh();
      }
    });
    rules.addEventListener('input', e => {
      const t = e.target, row = t.closest('.shiftrow');
      if (!row || !t.dataset.sf) return;
      const s = state.shifts.find(x => x.id === row.dataset.sid), f = t.dataset.sf;
      if (!s) return;
      if (f === 'brk' || f === 'min') s[f] = Math.max(0, +t.value || 0); else if (t.value) s[f] = t.value;
      refresh();
    });
    rules.addEventListener('click', e => {
      const row = e.target.closest('.shiftrow');
      if (e.target.closest('[data-delshift]') && row) {
        if (state.shifts.length <= 1) { toast('Mantenha pelo menos um turno.'); return; }
        const id = row.dataset.sid;
        state.shifts = state.shifts.filter(s => s.id !== id);
        Object.keys(state.grid).forEach(k => { Object.keys(state.grid[k]).forEach(d => { if (state.grid[k][d] === id) delete state.grid[k][d]; }); });
        state.employees.forEach(emp => { if (emp.turno === id) emp.turno = ''; });
        renderRules(); refresh();
      } else if (e.target.closest('[data-addhol]')) {
        const v = $('#holInput').value;
        if (!v) { toast('Escolha a data do feriado.'); return; }
        if (state.rules.feriados.indexOf(v) < 0) { state.rules.feriados.push(v); state.rules.feriados.sort(); }
        renderRules(); refresh();
      } else if (e.target.closest('[data-delhol]')) {
        const d = e.target.closest('[data-delhol]').dataset.delhol;
        state.rules.feriados = state.rules.feriados.filter(x => x !== d);
        renderRules(); refresh();
      } else if (e.target.closest('[data-addshift]')) {
        state.shifts.push({ id: uid('s'), name: 'Novo turno', start: '09:00', end: '18:00', brk: 60, min: 0 });
        renderRules(); refresh();
      } else if (e.target.closest('[data-reset]')) {
        if (!confirm('Restaurar regras, turnos e equipe de exemplo? Sua escala atual será apagada.')) return;
        const keep = state.start;
        state = E.demoState(keep);
        rules.close();
        compute();
        doGenerate(true);
      }
    });
  }

  /* ---------- eventos ---------- */
  function wire() {
    $('#btnGen').addEventListener('click', () => doGenerate(false));
    $('#btnFix').addEventListener('click', () => doFix(null));
    $('#btnTeam').addEventListener('click', () => { renderTeam(); openDlg('#dlgTeam'); });
    $('#btnRules').addEventListener('click', () => { renderRules(); openDlg('#dlgRules'); });
    $('#btnHours').addEventListener('click', () => { renderHours(); openDlg('#dlgHours'); });
    $('#prev').addEventListener('click', () => { state.start = E.addDays(state.start, -7 * state.weeks); refresh(); });
    $('#next').addEventListener('click', () => { state.start = E.addDays(state.start, 7 * state.weeks); refresh(); });
    $('#askForm').addEventListener('submit', e => {
      e.preventDefault();
      const i = $('#askInput'), t = i.value.trim();
      if (!t) return;
      i.value = '';
      doAsk(t);
    });

    const grid = $('#gridWrap');
    grid.addEventListener('click', e => { const td = e.target.closest('td.cell'); if (td) { e.stopPropagation(); openMenu(td); } });
    grid.addEventListener('mouseover', e => {
      const td = e.target.closest('td.cell');
      hovered = td ? { emp: td.dataset.emp, date: td.dataset.date } : null;
    });
    grid.addEventListener('mouseleave', () => { hovered = null; });

    $('#menu').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || !menuCtx) return;
      const code = b.dataset.code, ctx = menuCtx;
      closeMenu();
      setCell(ctx.emp, ctx.date, code === '' ? null : code);
    });
    document.addEventListener('click', e => { if (!e.target.closest('#menu')) closeMenu(); });

    $('#alerts').addEventListener('click', e => {
      const fx = e.target.closest('[data-fix]');
      const v = id => view.ev.violations[+id];
      if (fx) { e.stopPropagation(); doFix(v(fx.dataset.fix)); return; }
      const a = e.target.closest('.alert');
      if (a) flash(v(a.dataset.i));
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') { closeMenu(); return; }
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
      if (document.querySelector('dialog[open]') || !$('#busy').hidden) return;
      const t = hovered || menuCtx;
      if (!t || e.ctrlKey || e.metaKey || e.altKey) return;
      let code;
      if (e.key === 'f' || e.key === 'F') code = 'F';
      else if (e.key === 'Delete' || e.key === 'Backspace') code = null;
      else if (/^[1-9]$/.test(e.key) && state.shifts[+e.key - 1]) code = state.shifts[+e.key - 1].id;
      else return;
      e.preventDefault();
      closeMenu();
      setCell(t.emp, t.date, code);
    });
    wireDialogs();
  }

  /* ---------- início ---------- */
  async function init() {
    state = load();
    const first = !state;
    if (first) state = E.demoState(E.mondayOnOrAfter(todayISO()));
    wire();
    compute(); renderAll();
    if (first || view.empties === view.total) await doGenerate(true);
  }
  init();
})();

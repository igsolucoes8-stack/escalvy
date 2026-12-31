/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Engine from '@/engine/engine';
import { buildAssistantContext } from '@/lib/assistant-context';
import { askAssistant, reopenSchedule, saveSchedule, submitSchedule, type AssignmentRow } from './actions';

const E = Engine;
const PAL = [
  ['#fef3c7', '#92400e'],
  ['#dbeafe', '#1e40af'],
  ['#ede9fe', '#5b21b6'],
  ['#dcfce7', '#166534'],
  ['#fce7f3', '#9d174d'],
  ['#cffafe', '#155e75'],
];
// o que o assistente consultou para responder (mostrado abaixo da resposta)
const SOURCE_LABEL: Record<string, string> = {
  ver_empresa: 'empresa',
  listar_funcionarios: 'equipe',
  ver_dados_pessoais: 'dados pessoais',
  ver_remuneracao: 'salários',
  listar_turnos: 'turnos',
  ver_regras: 'regras',
  listar_escalas: 'lista de escalas',
  ver_escala: 'outra escala',
  ver_horas_e_custo: 'horas e custo',
  listar_ausencias: 'ausências',
  listar_usuarios: 'usuários',
  ver_auditoria: 'histórico',
};
const STATUS_LABEL: Record<string, string> = { draft: 'Rascunho', pending_approval: 'Em aprovação', published: 'Publicada', archived: 'Arquivada' };

const letter = (s: { name: string }) => (s.name || '?').trim().charAt(0).toUpperCase();
const fmtT = (t: string) => {
  const p = t.split(':');
  return String(+p[0]) + (p[1] && p[1] !== '00' ? ':' + p[1] : '');
};
const initials = (n: string) => n.trim().split(/\s+/).slice(0, 2).map((x) => x.charAt(0).toUpperCase()).join('');
const firstName = (n: string) => n.trim().split(/\s+/)[0];

// Nome curto que distingue pessoas com o mesmo primeiro nome: "Ana", ou "Ana S." / "Ana Souza" quando há repetição.
function shortLabels(list: { id: string; name: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const parts = (n: string) => n.trim().split(/\s+/);
  const candidates = (n: string) => {
    const p = parts(n);
    const c = [p[0]];
    if (p.length > 1) c.push(`${p[0]} ${p[1].charAt(0).toUpperCase()}.`, `${p[0]} ${p[1]}`, p.join(' '));
    return c;
  };
  const byFirst = new Map<string, { id: string; name: string }[]>();
  for (const e of list) {
    const k = norm(firstName(e.name));
    byFirst.set(k, [...(byFirst.get(k) ?? []), e]);
  }
  for (const group of byFirst.values()) {
    for (const e of group) {
      const mine = candidates(e.name);
      const others = group.filter((o) => o.id !== e.id).map((o) => candidates(o.name));
      // primeira variante que nenhum colega do grupo também use
      out[e.id] = mine.find((c) => !others.some((oc) => oc.includes(c))) ?? e.name.trim();
    }
  }
  return out;
}
const hue = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
};

type Grid = Record<string, Record<string, string>>;

// Largura da tela como fonte externa (sem estado extra): celular = 820px ou menos.
function subscribeWidth(cb: () => void) {
  window.addEventListener('resize', cb);
  return () => window.removeEventListener('resize', cb);
}
const isNarrow = () => window.innerWidth <= 820;

// Cronômetro e tela de carregamento ficam fora do componente (não são lógica de renderização).
function stopwatch(): () => number {
  const t0 = Date.now();
  return () => Date.now() - t0;
}

async function withBusy<T>(setBusy: (b: { title: string; p: number } | null) => void, title: string, fn: (prog: (p: number) => void) => Promise<T>): Promise<T> {
  const lap = stopwatch();
  setBusy({ title, p: 0 });
  try {
    const res = await fn((p) => setBusy({ title, p }));
    const rest = 700 - lap();
    if (rest > 0) {
      setBusy({ title, p: 1 });
      await new Promise((r) => setTimeout(r, rest));
    }
    return res;
  } finally {
    setBusy(null);
  }
}

interface Props {
  start: string;
  today: string;
  weeks: number;
  employees: any[];
  shifts: any[];
  rules: Record<string, any>;
  initialGrid: Grid;
  initialStatus: string;
  canEdit: boolean;
  canPublish: boolean;
  canEditTeam: boolean;
  prevStart: string;
  nextStart: string;
}

export default function Board({ start, today, weeks, employees: employeesProp, shifts, rules, initialGrid, initialStatus, canEdit, canPublish, canEditTeam, prevStart, nextStart }: Props) {
  const [grid, setGrid] = useState<Grid>(initialGrid);
  const [status, setStatus] = useState(initialStatus);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [busy, setBusy] = useState<{ title: string; p: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ emp: string; date: string; x: number; y: number } | null>(null);
  const [flash, setFlash] = useState<string[]>([]);
  const [weekChoice, setWeekView] = useState<number | 'all' | null>(null);
  const narrow = useSyncExternalStore(subscribeWidth, isNarrow, () => false);
  // No celular abre na semana de hoje (ou na primeira); no computador mostra o período inteiro.
  const todayWeek = Math.floor((new Date(today + 'T00:00:00Z').getTime() - new Date(start + 'T00:00:00Z').getTime()) / (7 * 86400000));
  const weekView: number | 'all' = weekChoice ?? (narrow ? (todayWeek >= 0 && todayWeek < weeks ? todayWeek : 0) : 'all');
  const [detailOpen, setDetailOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [askText, setAskText] = useState('');
  // Preferências mudadas por pedido em texto: valem na hora, sem recarregar a página.
  const [empOverrides, setEmpOverrides] = useState<Record<string, { folgaFixa?: number[]; turno?: string; indisponivel?: string[] }>>({});
  const [askReply, setAskReply] = useState<{ q: string; answer: string; lines: string[]; warns: string[]; sources: string } | null>(null);
  const employees = useMemo(() => employeesProp.map((e) => (empOverrides[e.id] ? { ...e, ...empOverrides[e.id] } : e)), [employeesProp, empOverrides]);
  const hovered = useRef<{ emp: string; date: string } | null>(null);
  const version = useRef(0);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const editable = canEdit && status !== 'published';

  const view = useMemo(() => {
    const ctx = E.makeCtx({ rules, shifts, employees, start, weeks });
    const rows = E.buildRows(ctx, grid);
    const ev = E.evaluate(ctx, rows);
    const byCell: Record<string, any[]> = {};
    const byEmp: Record<string, { erro: number; aviso: number }> = {};
    ev.violations.forEach((v: any, i: number) => {
      v.i = i;
      if (!v.empId) return;
      v.dates.forEach((d: string) => {
        (byCell[v.empId + '|' + d] = byCell[v.empId + '|' + d] || []).push(v);
      });
      const b = (byEmp[v.empId] = byEmp[v.empId] || { erro: 0, aviso: 0 });
      b[v.sev as 'erro' | 'aviso']++;
    });
    let empties = 0;
    ctx.employees.forEach((e: any) => {
      for (let i = E.PAD; i < E.PAD + ctx.N; i++) if (!rows[e.id][i]) empties++;
    });
    return { ctx, rows, ev, byCell, byEmp, cov: E.coverageStats(ctx, rows), empties, total: ctx.employees.length * ctx.N };
  }, [grid, rules, shifts, employees, start, weeks]);

  const showToast = useCallback((msg: string, ms = 5000) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), ms);
  }, []);

  const setCell = useCallback(
    (emp: string, date: string, code: string | null) => {
      if (!editable) return;
      setGrid((g) => {
        const row = { ...(g[emp] || {}) };
        if (code == null) delete row[date];
        else row[date] = code;
        return { ...g, [emp]: row };
      });
      version.current++;
      setDirty(true);
    },
    [editable],
  );

  const applyRows = useCallback(
    (rows: Record<string, (string | null)[]>, ids: string[]) => {
      const c = view.ctx;
      setGrid((g) => {
        const n: Grid = { ...g };
        ids.forEach((id) => {
          const row = { ...(n[id] || {}) };
          for (let i = E.PAD; i < E.PAD + c.N; i++) {
            const code = rows[id][i];
            const d = c.dates[i];
            if (code) row[d] = code;
            else delete row[d];
          }
          n[id] = row;
        });
        return n;
      });
      version.current++;
      setDirty(true);
    },
    [view.ctx],
  );

  /* ---------- salvar (automático) ---------- */
  const save = useCallback(
    async (silent = false): Promise<boolean> => {
      if (!editable) return true;
      const v = version.current;
      const c = view.ctx;
      const list: AssignmentRow[] = [];
      employees.forEach((e) => {
        const r = view.rows[e.id];
        for (let i = E.PAD; i < E.PAD + c.N; i++) {
          const code = r[i];
          if (code) list.push({ employee_id: e.id, work_date: c.dates[i], shift_id: code === 'F' ? null : code });
        }
      });
      setSaving(true);
      const res = await saveSchedule(start, weeks, list);
      setSaving(false);
      if (!res.ok) {
        if (!silent) showToast(res.error, 7000);
        return false;
      }
      if (version.current === v) setDirty(false);
      setSavedAt(res.savedAt ?? new Date().toISOString());
      return true;
    },
    [editable, view, employees, start, weeks, showToast],
  );

  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(() => {
    if (!dirty || !editable) return;
    const t = setTimeout(() => {
      void saveRef.current(true);
    }, 2500);
    return () => clearTimeout(t);
  }, [dirty, grid, editable]);

  /* ---------- IA: montar e corrigir ---------- */
  const stepText = (p: number) => (p < 0.2 ? 'Lendo as regras da escala 5×2…' : p < 0.5 ? 'Distribuindo as folgas…' : p < 0.8 ? 'Equilibrando a cobertura…' : 'Conferindo cada pessoa…');
  const runBusy = <T,>(title: string, fn: (prog: (p: number) => void) => Promise<T>) => withBusy(setBusy, title, fn);

  async function doGenerate() {
    if (!editable) return;
    if (employees.length === 0) return showToast('Cadastre a equipe primeiro.');
    if (view.empties < view.total && !confirm('Este período já tem escala. A IA vai refazer tudo (mudanças manuais serão perdidas). Continuar?')) return;
    const lap = stopwatch();
    const res = await runBusy('A IA está montando a escala…', (prog) => E.generate(view.ctx, view.rows, { onProgress: prog }));
    applyRows(res.rows, employees.map((e) => e.id));
    const secs = (lap() / 1000).toFixed(1).replace('.', ',');
    const left = res.ev.errors + res.ev.warnings;
    showToast(left === 0 ? `Pronto em ${secs} s. Nenhuma regra quebrada.` : `Pronto em ${secs} s, com ${left} ponto(s) de atenção.`, 6000);
  }

  async function doFix(v?: any) {
    if (!editable) return;
    if (!view.ev.violations.length) return showToast('Nada para corrigir.');
    const mutable: string[] | null = v && v.empId ? [v.empId] : null;
    const before = view.ev;
    const score = (ev: any) => ev.errors * 1000 + ev.warnings * 100;
    const res = await runBusy('A IA está corrigindo…', async (prog) => {
      let best: any = null;
      for (let t = 0; t < 3; t++) {
        const r = await E.optimize(view.ctx, view.rows, { mutable, penalty: 20, iterations: 12000, T0: 10, onProgress: (p: number) => prog((t + p) / 3) });
        const ev = E.evaluate(view.ctx, r.rows, true);
        const sc = score(ev);
        if (!best || sc < best.sc) best = { rows: r.rows, sc, ev };
        if (sc === 0) break;
      }
      return best;
    });
    if (res.sc >= score(before)) return showToast('Não achei uma correção sem quebrar outra regra. Troque o turno à mão ou revise as Regras.', 7000);
    applyRows(res.rows, mutable ?? employees.map((e) => e.id));
    setAlertsOpen(false);
    showToast(res.sc === 0 ? 'Corrigido. Escala dentro das regras.' : `Melhorou: de ${before.errors + before.warnings} para ${res.ev.errors + res.ev.warnings} ponto(s). O resto precisa de decisão sua.`, 6000);
  }

  async function doSubmit() {
    if (!confirm(canPublish ? 'Publicar a escala? Depois de publicada ela fica travada para edição.' : 'Enviar a escala para aprovação do dono ou administrador?')) return;
    if (!(await save(true))) return showToast('Não foi possível salvar antes de publicar. Tente novamente.', 7000);
    setBusy({ title: canPublish ? 'Publicando…' : 'Enviando…', p: 0.6 });
    const res = await submitSchedule(start);
    setBusy(null);
    if (!res.ok) return showToast(res.error, 8000);
    if (res.status) setStatus(res.status);
    showToast(res.message ?? 'Pronto.', 9000);
  }

  async function doReopen() {
    if (!confirm('Reabrir a escala como rascunho? Os funcionários deixam de ver a versão publicada até você publicar de novo.')) return;
    const res = await reopenSchedule(start);
    if (!res.ok) return showToast(res.error, 7000);
    if (res.status) setStatus(res.status);
    showToast(res.message ?? 'Escala reaberta.');
  }

  async function doAsk() {
    const text = askText.trim();
    if (!text) return;
    setBusy({ title: 'Pensando…', p: 0.3 });
    const contexto = buildAssistantContext(view.ctx, view.rows, view.ev, employees, shifts);
    const res = await askAssistant(text, { start, weeks, editable, contexto });
    setBusy(null);
    if (!res.ok) return showToast(res.error, 7000);
    setAskText('');

    const lines = [...res.said];
    const warns = [...res.notes];
    if (res.unknown.length) warns.push(`Não entendi: “${res.unknown.join('”, “')}”.`);
    const sources = [...new Set(res.consulted.map((c) => SOURCE_LABEL[c] ?? c))].join(', ');
    const reply = () => setAskReply({ q: text, answer: res.answer, lines, warns, sources });
    if (!res.updates.length && !res.absences.length && !res.edits.length) return reply();

    // preferências e ausências valem já; depois a escala é reajustada pelo motor de regras
    const next = { ...empOverrides };
    res.updates.forEach((u) => {
      next[u.id] = { ...next[u.id], folgaFixa: u.folgaFixa, turno: u.turno };
    });
    res.absences.forEach((a) => {
      next[a.id] = { ...next[a.id], indisponivel: a.dates };
    });
    setEmpOverrides(next);
    if (view.empties === view.total) {
      warns.push('A escala ainda está vazia: a IA vai respeitar isso quando você montar.');
      return reply();
    }

    const emps2 = employeesProp.map((e) => (next[e.id] ? { ...e, ...next[e.id] } : e));
    const ctx2 = E.makeCtx({ rules, shifts, employees: emps2, start, weeks });
    const rows2 = E.buildRows(ctx2, grid);
    const edits = res.edits.map((j) => ({ empId: j.id, date: j.date, code: j.code }));
    // E.applyPreferences garante que o ajuste nunca deixa a escala com mais erros de regra do que antes
    const out = await runBusy('A IA está ajustando a escala…', (prog) => E.applyPreferences(ctx2, rows2, { edits, onProgress: prog }));
    applyRows(out.rows, employeesProp.map((e) => e.id));

    const lab = shortLabels(employees);
    const nm = (id: string) => lab[id] || firstName(employees.find((e) => e.id === id)?.name ?? '');
    out.rejected.forEach((r: any) => warns.push(`Não apliquei: ${nm(r.edit.empId)} em ${E.fmtDM(r.edit.date)} — ${r.why}.`));
    const touched = new Set<string>(res.updates.map((u) => u.id));
    const unmet = out.ev.violations.filter((v: any) => v.type === 'preferencia' && touched.has(v.empId)).length;
    if (out.errors > 0) warns.push(`Ainda há ${out.errors} erro(s) de regra na escala; use “Corrigir”.`);
    else if (!out.changed) lines.push('Nada precisou mudar na escala (ou mudar quebraria uma regra).');
    else lines.push('Escala ajustada, sem quebrar nenhuma regra.');
    if (unmet) warns.push(`${unmet} dia(s) da folga pedida não deu para atender sem quebrar a regra ou a cobertura.`);
    reply();
  }

  /* ---------- teclado e menu ---------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenu(null);
        setAlertsOpen(false);
        setAskOpen(false);
        return;
      }
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea' || busy || !editable) return;
      const t = hovered.current ?? (menu ? { emp: menu.emp, date: menu.date } : null);
      if (!t || e.ctrlKey || e.metaKey || e.altKey) return;
      let code: string | null;
      if (e.key === 'f' || e.key === 'F') code = 'F';
      else if (e.key === 'Delete' || e.key === 'Backspace') code = null;
      else if (/^[1-9]$/.test(e.key) && shifts[+e.key - 1]) code = shifts[+e.key - 1].id;
      else return;
      e.preventDefault();
      setMenu(null);
      setCell(t.emp, t.date, code);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, editable, menu, shifts, setCell]);

  function openMenu(e: React.MouseEvent, emp: string, date: string) {
    if (!editable) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const mw = 250;
    const mh = 70 + (shifts.length + 2) * 52;
    setMenu({
      emp,
      date,
      x: Math.max(8, Math.min(r.left, window.innerWidth - mw - 8)),
      y: r.bottom + mh + 8 > window.innerHeight ? Math.max(8, r.top - mh - 4) : r.bottom + 4,
    });
  }

  function flashViolation(v: any) {
    setAlertsOpen(false);
    const keys = v.empId ? v.dates.map((d: string) => `${v.empId}|${d}`) : v.dates.map((d: string) => `day|${d}`);
    if (weekView !== 'all') {
      const idx = Math.floor((new Date(v.dates[0] + 'T00:00:00Z').getTime() - new Date(start + 'T00:00:00Z').getTime()) / (7 * 86400000));
      if (idx >= 0 && idx < weeks) setWeekView(idx);
    }
    setFlash(keys);
    setTimeout(() => {
      const first = v.empId ? document.querySelector(`td[data-key="${keys[0]}"]`) : document.querySelector(`th[data-day="${v.dates[0]}"]`);
      first?.scrollIntoView({ inline: 'center', block: 'center', behavior: 'smooth' });
    }, 60);
    setTimeout(() => setFlash([]), 1800);
  }

  /* ---------- apresentação ---------- */
  const { ctx, rows, ev, byCell, byEmp, cov } = view;
  const P = E.PAD;
  const labels = useMemo(() => shortLabels(employees), [employees]);
  const nameOf = (id: string | null) => employees.find((e) => e.id === id)?.name ?? 'Equipe';
  const regimeText =
    E.regimesDoPeriodo(ctx)
      .map((r: any) => `${r.maxHorasSemana}h e ${r.minFolgas} folga${r.minFolgas === 1 ? '' : 's'} por semana` + (r.ate && !r.de ? ` (até ${E.fmtBR(r.ate)})` : r.de && !r.ate ? ` (desde ${E.fmtBR(r.de)})` : r.de ? ` (${E.fmtBR(r.de)} a ${E.fmtBR(r.ate)})` : ''))
      .join(' → ');

  const hasTeam = employees.length > 0;
  const hasSchedule = hasTeam && view.empties !== view.total;

  let capCls = '';
  let capText = '';
  let capDetail: React.ReactNode = null;
  if (!hasTeam) {
    capText = 'Falta a equipe';
  } else if (!hasSchedule) {
    capText = 'Sem escala neste período';
  } else if (ev.status === 'invalido') {
    capCls = 'bad';
    capText = `${ev.errors} fora da regra`;
    capDetail = (
      <p>
        Há <b>{ev.errors}</b> ponto{ev.errors > 1 ? 's' : ''} que quebra{ev.errors > 1 ? 'm' : ''} a lei ou as suas regras. Toque em <b>Alertas</b> para ver cada um, ou em <b>Corrigir</b> para a IA ajustar.
      </p>
    );
  } else if (ev.status === 'pendente') {
    capCls = 'pend';
    capText = 'Pendente de confirmação';
    capDetail = (
      <p>
        Nenhuma regra foi quebrada, mas o sistema ainda não pode tratar a escala como válida: falta você confirmar que revisou a lei e a sua convenção coletiva, em <Link href="/app/regras">Regras</Link>.
      </p>
    );
  } else {
    capCls = ev.warnings ? 'warn' : 'ok';
    capText = ev.warnings ? `Dentro das regras · ${ev.warnings} aviso${ev.warnings > 1 ? 's' : ''}` : 'Dentro das regras';
    capDetail = <p>Tudo certo com as regras que você configurou e confirmou.</p>;
  }

  const covShifts = ctx.shifts.filter((s: any) => s.min > 0);
  const errs = ev.violations.filter((v: any) => v.sev === 'erro');
  const warns = ev.violations.filter((v: any) => v.sev !== 'erro');
  const end = E.addDays(start, ctx.N - 1);
  const dayIdx = weekView === 'all' ? Array.from({ length: ctx.N }, (_, d) => d) : Array.from({ length: 7 }, (_, d) => weekView * 7 + d);

  const alertItem = (v: any) => (
    <div key={v.i} className={`alert-item ${v.sev}`} onClick={() => flashViolation(v)}>
      <div className="a-top">
        <b>{v.empId ? nameOf(v.empId) : 'Cobertura'}</b>
        <span className="tag">{E.TYPE_LABEL[v.type] || v.type}</span>
      </div>
      <p>{v.msg}</p>
      <span className="src">Base: {v.src}</span>
      {editable && (
        <button
          className="btn tint sm"
          onClick={(e) => {
            e.stopPropagation();
            void doFix(v);
          }}
        >
          ✦ Corrigir com IA
        </button>
      )}
    </div>
  );
  const alertsList =
    ev.violations.length === 0 ? (
      <div className="alerts-ok">
        <div className="big">✓</div>
        <b style={{ color: 'var(--ink)', display: 'block' }}>Tudo certo</b>
        <p style={{ marginTop: 6, fontSize: 14 }}>Se você mexer em alguém e sair da regra, o aviso aparece aqui na hora.</p>
      </div>
    ) : (
      <>
        {errs.length > 0 && <h3 className="alerts-h">Fora da regra · {errs.length}</h3>}
        {errs.map(alertItem)}
        {warns.length > 0 && <h3 className="alerts-h">Atenção · {warns.length}</h3>}
        {warns.map(alertItem)}
      </>
    );

  const saveText = saving ? 'Salvando…' : dirty ? 'Alterações não salvas' : savedAt ? `Salvo às ${new Date(savedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : '';

  return (
    <main className="page wide">
      <div className="page-head">
        <div>
          <h1 className="large-title">Escala</h1>
          <p className="sub">
            {E.fmtDM(start)} a {E.fmtDM(end)} · <strong style={{ fontWeight: 600 }}>{STATUS_LABEL[status] ?? status}</strong>
            {saveText && <span className="save-state"> · {saveText}</span>}
          </p>
        </div>
        <div className="board-tools" style={{ margin: 0 }}>
          <div className="period-nav">
            <Link href={`/app/escala?start=${prevStart}`} aria-label="Período anterior">
              ‹
            </Link>
            <span>
              {E.fmtDM(start)} – {E.fmtDM(end)}
            </span>
            <Link href={`/app/escala?start=${nextStart}`} aria-label="Próximo período">
              ›
            </Link>
          </div>
          <button className={`status-cap ${capCls}`} onClick={() => setDetailOpen((o) => !o)} aria-expanded={detailOpen}>
            <i /> {capText}
          </button>
        </div>
      </div>

      {detailOpen && hasSchedule && (
        <div className="status-detail">
          {capDetail}
          <p>
            Regime no período: <b>{regimeText}</b>.
          </p>
          {view.empties > 0 && <p>{view.empties} dia(s) ainda sem definição.</p>}
          {ev.holidayWarnings > 0 && <p>{ev.holidayWarnings} trabalho(s) em feriado para conferir.</p>}
        </div>
      )}

      {!hasTeam ? (
        <div className="card">
          <h3>Vamos começar</h3>
          <p className="lead">Em três passos a sua escala está pronta.</p>
          <div className="steps">
            <div className="step">
              <span className="n">1</span>
              <span className="grow">
                <b>Adicione a equipe</b>
                <small>Dá para colar vários nomes de uma vez.</small>
              </span>
              <Link className="btn primary" href="/app/equipe/novo">
                Adicionar
              </Link>
            </div>
            <div className="step" style={{ opacity: 0.55 }}>
              <span className="n">2</span>
              <span className="grow">
                <b>A IA monta a escala</b>
                <small>Respeitando folgas, domingos e descansos.</small>
              </span>
            </div>
            <div className="step" style={{ opacity: 0.55 }}>
              <span className="n">3</span>
              <span className="grow">
                <b>Publique para a equipe</b>
                <small>Cada pessoa vê a própria escala no celular.</small>
              </span>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="board-tools">
            <div className="seg">
              {Array.from({ length: ctx.weeks }, (_, w) => (
                <button key={w} className={weekView === w ? 'on' : ''} onClick={() => setWeekView(w)}>
                  Sem. {w + 1}
                </button>
              ))}
              <button className={weekView === 'all' ? 'on' : ''} onClick={() => setWeekView('all')}>
                Tudo
              </button>
            </div>
            {canEditTeam && (
              <button className="btn tint sm" onClick={() => setAskOpen(true)}>
                ✦ Pedir à IA
              </button>
            )}
          </div>

          <div className="board-layout">
            <div className={`grid-wrap`}>
              <table className={`grid${editable ? '' : ' ro'}`}>
                <thead>
                  <tr>
                    <th className="name-col" rowSpan={2}>
                      Equipe
                    </th>
                    {weekView === 'all' ? (
                      Array.from({ length: ctx.weeks }, (_, w) => (
                        <th key={w} className="wk" colSpan={7}>
                          Semana {w + 1} · {E.fmtDM(ctx.dates[P + w * 7])} – {E.fmtDM(ctx.dates[P + w * 7 + 6])}
                        </th>
                      ))
                    ) : (
                      <th className="wk" colSpan={7}>
                        Semana {weekView + 1} · {E.fmtDM(ctx.dates[P + weekView * 7])} – {E.fmtDM(ctx.dates[P + weekView * 7 + 6])}
                      </th>
                    )}
                  </tr>
                  <tr>
                    {dayIdx.map((d) => {
                      const i = P + d;
                      const dow = ctx.dows[i];
                      return (
                        <th key={d} data-day={ctx.dates[i]} className={`day ${dow === 0 ? 'sun' : ''} ${dow === 1 ? 'wk-start' : ''} ${flash.includes('day|' + ctx.dates[i]) ? 'flash' : ''}`}>
                          <span>{E.DOW_SHORT[dow]}</span>
                          <b>{ctx.dates[i].slice(8)}</b>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {employees.map((e) => {
                    const b = byEmp[e.id];
                    return (
                      <tr key={e.id}>
                        <th className="name-col">
                          <div className="who">
                            <span className="avatar" style={{ background: `hsl(${hue(e.id + e.name)} 55% 46%)` }}>
                              {initials(e.name)}
                            </span>
                            <div className="who-t">
                              <b title={e.name}>{labels[e.id] ?? firstName(e.name)}</b>
                              <small>{e.role}</small>
                            </div>
                            {b && (b.erro ? <span className="badge" title="Pontos fora da regra">{b.erro}</span> : <span className="badge w" title="Pontos de atenção">{b.aviso}</span>)}
                          </div>
                        </th>
                        {dayIdx.map((d) => {
                          const i = P + d;
                          const date = ctx.dates[i];
                          const code = rows[e.id][i];
                          const s = code && code !== 'F' ? ctx.shiftMap[code] : null;
                          const vs = byCell[e.id + '|' + date] || [];
                          const bad = vs.some((v: any) => v.sev === 'erro');
                          const warn = !bad && vs.length > 0;
                          const dow = ctx.dows[i];
                          const idx = s ? shifts.findIndex((x) => x.id === s.id) : -1;
                          const pal = PAL[Math.max(0, idx) % PAL.length];
                          let title = `${e.name} · ${E.DOW_SHORT[dow]} ${E.fmtDM(date)}\n${s ? `${s.name} ${s.start}–${s.end} (${E.fmtH(s.netH)})` : code === 'F' ? 'Folga' : 'Sem definição'}`;
                          vs.forEach((v: any) => {
                            title += `\n${v.sev === 'erro' ? '✖' : '▲'} ${v.msg}`;
                          });
                          const key = `${e.id}|${date}`;
                          const cls = ['cell', s ? 'work' : code === 'F' ? 'off' : 'empty', bad ? 'bad' : '', warn ? 'warn' : '', dow === 0 ? 'sun' : '', dow === 1 ? 'wk-start' : '', flash.includes(key) ? 'flash' : ''].join(' ');
                          return (
                            <td
                              key={d}
                              data-key={key}
                              className={cls}
                              style={s ? ({ '--bg-c': pal[0], '--fg-c': pal[1] } as React.CSSProperties) : undefined}
                              title={title}
                              onClick={(ev2) => openMenu(ev2, e.id, date)}
                              onMouseEnter={() => (hovered.current = { emp: e.id, date })}
                              onMouseLeave={() => (hovered.current = null)}
                            >
                              <div>
                                {s ? (
                                  <>
                                    <i>{letter(s)}</i>
                                    <small>
                                      {fmtT(s.start)}–{fmtT(s.end)}
                                    </small>
                                  </>
                                ) : (
                                  <small>{code === 'F' ? 'Folga' : '—'}</small>
                                )}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  {covShifts.map((s: any) => (
                    <tr key={s.id}>
                      <th className="name-col">
                        {s.name} <span style={{ fontWeight: 400 }}>· mín. {s.min}</span>
                      </th>
                      {dayIdx.map((d) => {
                        const p = cov[d];
                        return (
                          <td key={p.date} className={`${p.by[s.id] < s.min ? 'low' : ''}${p.dow === 1 ? ' wk-start' : ''}`}>
                            {p.by[s.id]}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  <tr>
                    <th className="name-col">Total no dia</th>
                    {dayIdx.map((d) => {
                      const p = cov[d];
                      return (
                        <td key={p.date} className={p.dow === 1 ? 'wk-start' : ''}>
                          {p.total}
                        </td>
                      );
                    })}
                  </tr>
                </tfoot>
              </table>
            </div>

            <aside className="alerts-panel">{alertsList}</aside>
          </div>

          <p className="kbd-hint">
            {editable ? (
              <>
                Toque numa célula para escolher o turno. No computador: passe o mouse e aperte <kbd>F</kbd> (folga), <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> (turnos) ou <kbd>Del</kbd>.
              </>
            ) : status === 'published' ? (
              'Escala publicada: travada para edição.'
            ) : (
              'Você pode ver a escala, mas não editar.'
            )}
          </p>
        </>
      )}

      {/* barra flutuante de ações */}
      {hasTeam && (
        <div className="float-bar glass">
          {editable && (
            <button className="btn primary" onClick={() => void doGenerate()}>
              ✦ Montar<span className="hide-sm">&nbsp;com IA</span>
            </button>
          )}
          {editable && (
            <button className="btn bar" onClick={() => void doFix()}>
              Corrigir
            </button>
          )}
          <button className="btn bar alerts-btn" onClick={() => setAlertsOpen(true)}>
            Alertas {ev.violations.length > 0 && <span className="count">{ev.violations.length}</span>}
          </button>
          {canEdit && status !== 'published' && (
            <button className="btn bar" onClick={() => void doSubmit()} disabled={!hasSchedule || ev.errors > 0} title={ev.errors > 0 ? 'Corrija os pontos fora da regra antes de publicar' : ''}>
              {canPublish ? 'Publicar' : 'Enviar'}
            </button>
          )}
          {canPublish && status === 'published' && (
            <button className="btn bar" onClick={() => void doReopen()}>
              Reabrir
            </button>
          )}
        </div>
      )}

      {/* folha de alertas (celular e telas médias) */}
      {alertsOpen && (
        <div className="sheet-wrap" onClick={() => setAlertsOpen(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Alertas">
            <div className="grab" />
            <h3>Alertas</h3>
            {alertsList}
          </div>
        </div>
      )}

      {/* assistente: perguntas e pedidos em texto */}
      {askOpen && (
        <div className="sheet-wrap" onClick={() => setAskOpen(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Pedir à IA">
            <div className="grab" />
            <h3>Pergunte ou peça uma mudança</h3>
            <p className="hint" style={{ marginBottom: 12 }}>
              A IA consulta a equipe, as escalas e as regras que o seu acesso permite, e faz ajustes na escala sem quebrar regra. Cadastros ela só lê.
            </p>
            {askReply && (
              <div className="ask-reply" aria-live="polite">
                <div className="q">{askReply.q}</div>
                {askReply.answer && <p className="a">{askReply.answer}</p>}
                {askReply.sources && <div className="q">Consultei: {askReply.sources}</div>}
                {askReply.lines.length > 0 && (
                  <ul className="ok">
                    {askReply.lines.map((l, i) => (
                      <li key={i}>{l}</li>
                    ))}
                  </ul>
                )}
                {askReply.warns.length > 0 && (
                  <ul className="warn">
                    {askReply.warns.map((l, i) => (
                      <li key={i}>{l}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <textarea className="input" autoFocus rows={3} maxLength={600} value={askText} onChange={(e) => setAskText(e.target.value)} placeholder="Ex.: Bruno de férias de 10 a 14 · A Ana folga todo sábado · Quem trabalha no domingo?" aria-label="Pedido ou pergunta" />
            <div className="examples">
              {['Ana folga sábado', 'Bruno de férias de 10 a 14', 'Quem trabalha no domingo?', 'Troca Ana e Diego na sexta', 'Tem alguém fora da regra?', 'Quem tem mais horas extras?'].map((ex) => (
                <button key={ex} type="button" onClick={() => setAskText(ex)}>
                  {ex}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
              <button className="btn" onClick={() => setAskOpen(false)} style={{ flex: 1 }}>
                Fechar
              </button>
              <button className="btn primary" disabled={!askText.trim()} onClick={() => void doAsk()} style={{ flex: 2 }}>
                Enviar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* seletor de turno */}
      {menu && (
        <>
          <div className="cell-scrim" onClick={() => setMenu(null)} />
          <div className="cell-menu glass" style={{ left: menu.x, top: menu.y }} role="menu">
            <div className="who-line">
              {(menu.emp && labels[menu.emp]) || firstName(nameOf(menu.emp))} ·{E.DOW_SHORT[E.dowOf(menu.date)]} {E.fmtDM(menu.date)}
            </div>
            {shifts.map((s, i) => {
              const sh = ctx.shiftMap[s.id];
              const pal = PAL[i % PAL.length];
              return (
                <button
                  key={s.id}
                  role="menuitem"
                  onClick={() => {
                    setCell(menu.emp, menu.date, s.id);
                    setMenu(null);
                  }}
                >
                  <span className="chip-s" style={{ background: pal[0], color: pal[1] }}>
                    {letter(s)}
                  </span>
                  {s.name}
                  <small>
                    {fmtT(s.start)}–{fmtT(s.end)} · {E.fmtH(sh.netH)}
                  </small>
                </button>
              );
            })}
            <button
              role="menuitem"
              onClick={() => {
                setCell(menu.emp, menu.date, 'F');
                setMenu(null);
              }}
            >
              <span className="chip-s" style={{ background: 'var(--fill)', color: 'var(--faint)' }}>
                F
              </span>
              Folga
            </button>
            <hr />
            <button
              role="menuitem"
              onClick={() => {
                setCell(menu.emp, menu.date, null);
                setMenu(null);
              }}
            >
              <span className="chip-s" style={{ border: '1.5px dashed var(--line)', color: 'var(--faint)' }}>
                –
              </span>
              Limpar
            </button>
          </div>
        </>
      )}

      {busy && (
        <div className="busy">
          <div className="busy-card">
            <div className="spinner" />
            <b>{busy.title}</b>
            <span>{stepText(busy.p)}</span>
            <div className="progress">
              <i style={{ width: `${Math.round(busy.p * 100)}%` }} />
            </div>
          </div>
        </div>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </main>
  );
}

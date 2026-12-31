/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { useEffect, useState } from 'react';
import E from '@/engine/engine';
import type { Cell } from '@/lib/ai-apply';
import { buildAssistantContext } from '@/lib/assistant-context';
import { askAssistant, type Proposal } from './actions';
import { assistantHistory, confirmAssistant, undoAssistant, type AiHistoryItem } from './assistant-actions';

type Grid = Record<string, Record<string, string>>;

interface Props {
  open: boolean;
  onClose: () => void;
  start: string;
  weeks: number;
  editable: boolean;
  view: { ctx: any; rows: any; ev: any; empties: number; total: number };
  grid: Grid;
  employees: any[];
  shifts: any[];
  rules: any;
  applyCells: (cells: Cell[]) => void;
  setBusy: (b: { title: string; p: number } | null) => void;
  showToast: (msg: string, ms?: number) => void;
}

interface Pending {
  id: string;
  lines: string[];
  cellLines: string[];
  cells: Cell[];
  baseGrid: Grid; // a prévia só vale se a escala não mudou depois dela
}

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

const EXAMPLES = ['Ana folga sábado', 'Bruno de férias de 10 a 14', 'Quem trabalha no domingo?', 'Troca Ana e Diego na sexta', 'Mude o cargo do Bruno para Gerente', 'Quem tem mais horas extras?'];

// Monta a prévia no navegador: aplica as mudanças "de mentira" e deixa o motor de regras reajustar a escala.
async function simulate(p: Props, proposal: Proposal, onProgress: (x: number) => void) {
  const { patches } = proposal;
  const employees = p.employees.map((e) => {
    const away = new Set<string>(e.indisponivel ?? []);
    (patches.addDays[e.id] ?? []).forEach((d) => away.add(d));
    (patches.removeDays[e.id] ?? []).forEach((d) => away.delete(d));
    return { ...e, ...patches.employees[e.id], indisponivel: [...away].sort() };
  });
  const shifts = p.shifts.map((s) => patches.shifts[s.id] ?? s);
  const ctx = E.makeCtx({ rules: { ...p.rules, ...patches.rules }, shifts, employees, start: p.start, weeks: p.weeks });
  let after = E.buildRows(ctx, p.grid);
  const warns: string[] = [];

  const hasSchedule = p.view.empties < p.view.total;
  const movesSchedule =
    proposal.edits.length > 0 ||
    Object.keys(patches.addDays).length > 0 ||
    Object.values(patches.employees).some((x) => 'folgaFixa' in x || 'turno' in x);
  if (movesSchedule && p.editable && hasSchedule) {
    const edits = proposal.edits.map((j) => ({ empId: j.id, date: j.date, code: j.code }));
    // o motor garante que o ajuste nunca deixa a escala com mais erros de regra
    const out = await E.applyPreferences(ctx, after, { edits, onProgress });
    after = out.rows;
    out.rejected.forEach((r: any) => warns.push(`Não vou aplicar: ${p.employees.find((e) => e.id === r.edit.empId)?.name ?? ''} em ${E.fmtDM(r.edit.date)} — ${r.why}.`));
    const touched = new Set(Object.keys(patches.employees));
    const unmet = out.ev.violations.filter((v: any) => v.type === 'preferencia' && touched.has(v.empId)).length;
    if (unmet) warns.push(`${unmet} dia(s) da folga pedida não dá para atender sem quebrar a regra ou a cobertura.`);
  } else if (movesSchedule && !hasSchedule) {
    warns.push('A escala deste período está vazia: a IA vai respeitar isso quando você montar.');
  }

  const cells: Cell[] = [];
  const P = E.PAD;
  p.employees.forEach((e) => {
    for (let i = P; i < P + p.view.ctx.N; i++) {
      const from = p.view.rows[e.id]?.[i] ?? null;
      const to = after[e.id]?.[i] ?? null;
      if (from !== to) cells.push({ id: e.id, date: p.view.ctx.dates[i], from, to });
    }
  });

  if (hasSchedule) {
    const errors = E.evaluate(ctx, after).errors;
    if (errors > p.view.ev.errors) warns.push(`Atenção: com essa mudança o período aberto passa a ter ${errors} ponto(s) fora da regra (hoje: ${p.view.ev.errors}). Depois use “Corrigir”.`);
  }
  return { cells, warns };
}

export default function AssistantSheet(p: Props) {
  const [text, setText] = useState('');
  const [reply, setReply] = useState<{ q: string; answer: string; warns: string[]; sources: string } | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [applied, setApplied] = useState<string | null>(null); // última alteração confirmada nesta tela
  const [history, setHistory] = useState<AiHistoryItem[]>([]);
  const [showHistory, setShowHistory] = useState(false);

  const loadHistory = () => assistantHistory().then(setHistory).catch(() => setHistory([]));
  useEffect(() => {
    if (p.open) void loadHistory();
  }, [p.open]);

  if (!p.open) return null;

  const shiftName = (code: string | null) => (code === null ? 'vazio' : code === 'F' ? 'Folga' : (p.shifts.find((s) => s.id === code)?.name ?? 'turno'));
  const cellText = (c: Cell) => `${p.employees.find((e) => e.id === c.id)?.name ?? ''} · ${E.DOW_SHORT[E.dowOf(c.date)]} ${E.fmtDM(c.date)}: ${shiftName(c.from)} → ${shiftName(c.to)}`;

  async function send() {
    const q = text.trim();
    if (!q) return;
    setPending(null);
    setApplied(null);
    p.setBusy({ title: 'Pensando…', p: 0.3 });
    try {
      const contexto = buildAssistantContext(p.view.ctx, p.view.rows, p.view.ev, p.employees, p.shifts);
      const res = await askAssistant(q, { start: p.start, weeks: p.weeks, editable: p.editable, contexto });
      if (!res.ok) return p.showToast(res.error, 7000);
      setText('');
      const warns = [...res.notes];
      if (res.unknown.length) warns.push(`Não entendi: “${res.unknown.join('”, “')}”.`);
      const sources = [...new Set(res.consulted.filter((c) => !c.startsWith('propor_')).map((c) => SOURCE_LABEL[c] ?? c))].join(', ');
      if (res.proposal) {
        const sim = await simulate(p, res.proposal, (x) => p.setBusy({ title: 'Preparando a prévia…', p: x }));
        warns.push(...sim.warns);
        if (res.proposal.lines.length || sim.cells.length) {
          setPending({ id: res.proposal.id, lines: res.proposal.lines, cellLines: sim.cells.map(cellText), cells: sim.cells, baseGrid: p.grid });
        } else warns.push('Nada precisa mudar (ou mudar quebraria uma regra).');
      }
      setReply({ q, answer: res.answer, warns, sources });
    } catch {
      p.showToast('Não foi possível falar com o assistente. Tente de novo.', 7000);
    } finally {
      p.setBusy(null);
    }
  }

  async function confirmPending() {
    if (!pending) return;
    if (pending.cells.length && pending.baseGrid !== p.grid) {
      setPending(null);
      return p.showToast('A escala mudou depois da prévia. Peça de novo.', 7000);
    }
    p.setBusy({ title: 'Gravando…', p: 0.6 });
    try {
      const res = await confirmAssistant(pending.id, pending.cells);
      if (!res.ok) {
        setPending(null);
        return p.showToast(res.error, 8000);
      }
      if (pending.cells.length) p.applyCells(pending.cells);
      setApplied(pending.id);
      setPending(null);
      void loadHistory();
    } catch {
      p.showToast('Não foi possível confirmar. Confira os dados antes de tentar de novo.', 8000);
    } finally {
      p.setBusy(null);
    }
  }

  async function undo(id: string) {
    p.setBusy({ title: 'Desfazendo…', p: 0.6 });
    try {
      const res = await undoAssistant(id, p.start);
      if (!res.ok) return p.showToast(res.error, 8000);
      // só volta a célula que continua como a IA deixou; o que foi mexido depois à mão fica
      const back = res.cells.filter((c) => (p.grid[c.id]?.[c.date] ?? null) === c.to).map((c) => ({ ...c, from: c.to, to: c.from }));
      if (back.length) p.applyCells(back);
      const kept = res.cells.length - back.length;
      const notes = [...res.skipped, ...(kept ? [`${kept} dia(s) da escala mudaram depois e ficaram como estão.`] : [])];
      p.showToast(notes.length ? `Desfeito em parte. ${notes.join(' ')}` : 'Desfeito.', notes.length ? 10000 : 4000);
      if (applied === id) setApplied(null);
      void loadHistory();
    } catch {
      p.showToast('Não foi possível desfazer. Tente de novo.', 7000);
    } finally {
      p.setBusy(null);
    }
  }

  const shown = pending ? [...pending.lines, ...pending.cellLines.slice(0, 14)] : [];
  const hidden = pending ? pending.cellLines.length - Math.min(14, pending.cellLines.length) : 0;

  return (
    <div className="sheet-wrap" onClick={p.onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Pedir à IA">
        <div className="grab" />
        <h3>Pergunte ou peça uma mudança</h3>
        <p className="hint" style={{ marginBottom: 12 }}>
          A IA consulta os dados que o seu acesso permite. Toda mudança aparece antes como prévia: só vale depois que você confirma, e dá para desfazer.
        </p>

        {reply && (
          <div className="ask-reply" aria-live="polite">
            <div className="q">{reply.q}</div>
            {reply.answer && <p className="a">{reply.answer}</p>}
            {reply.sources && <div className="q">Consultei: {reply.sources}</div>}
            {reply.warns.length > 0 && (
              <ul className="warn">
                {reply.warns.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {pending && (
          <div className="ask-preview">
            <b>Prévia: nada foi salvo ainda</b>
            <ul>
              {shown.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
              {hidden > 0 && <li>e mais {hidden} dia(s) na escala.</li>}
            </ul>
            <div className="row">
              <button className="btn" onClick={() => setPending(null)}>
                Descartar
              </button>
              <button className="btn primary" onClick={() => void confirmPending()}>
                Confirmar
              </button>
            </div>
          </div>
        )}

        {applied && (
          <div className="ask-preview done">
            <b>✓ Alterações aplicadas</b>
            <button className="btn sm" onClick={() => void undo(applied)}>
              Desfazer
            </button>
          </div>
        )}

        <textarea className="input" autoFocus rows={3} maxLength={600} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ex.: Bruno de férias de 10 a 14 · A Ana folga todo sábado · Quem trabalha no domingo?" aria-label="Pedido ou pergunta" />
        <div className="examples">
          {EXAMPLES.map((ex) => (
            <button key={ex} type="button" onClick={() => setText(ex)}>
              {ex}
            </button>
          ))}
        </div>

        {history.length > 0 && (
          <div className="ask-history">
            <button type="button" className="btn plain sm" onClick={() => setShowHistory((v) => !v)} aria-expanded={showHistory}>
              {showHistory ? '▾' : '▸'} Últimas alterações da IA
            </button>
            {showHistory &&
              history.map((h) => (
                <div key={h.id} className="item">
                  <div>
                    <small>
                      {h.when} · {h.status === 'undone' ? 'desfeita' : 'aplicada'}
                    </small>
                    <div>{h.lines.slice(0, 3).join(' · ') || h.request}</div>
                    {h.lines.length > 3 && <small>e mais {h.lines.length - 3}</small>}
                  </div>
                  {h.status === 'applied' && (
                    <button type="button" className="btn sm" onClick={() => void undo(h.id)}>
                      Desfazer
                    </button>
                  )}
                </div>
              ))}
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
          <button className="btn" onClick={p.onClose} style={{ flex: 1 }}>
            Fechar
          </button>
          <button className="btn primary" disabled={!text.trim()} onClick={() => void send()} style={{ flex: 2 }}>
            Enviar
          </button>
        </div>
      </div>
    </div>
  );
}

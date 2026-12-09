'use client';

import Link from 'next/link';
import { useActionState, useMemo, useRef, useState } from 'react';
import { buildPreview, parseDelimited, templateCsv, type PreviewRow, type ShiftRef } from '@/lib/import-employees';
import { DOW_SHORT } from '@/lib/mapping';
import { importEmployees, type ImportState } from './actions';

const cellToText = (v: unknown): string => {
  if (v == null) return '';
  if (v instanceof Date) return `${v.getUTCFullYear()}-${String(v.getUTCMonth() + 1).padStart(2, '0')}-${String(v.getUTCDate()).padStart(2, '0')}`;
  return String(v);
};

export default function ImportEmployees({ shifts, existingNames, canSeeSalary }: { shifts: ShiftRef[]; existingNames: string[]; canSeeSalary: boolean }) {
  const [table, setTable] = useState<string[][] | null>(null);
  const [source, setSource] = useState('');
  const [pasted, setPasted] = useState('');
  const [readError, setReadError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [state, action, pending] = useActionState<ImportState, FormData>(importEmployees, undefined);

  const preview = useMemo(() => (table ? buildPreview(table, shifts, existingNames) : null), [table, shifts, existingNames]);
  const shiftName = useMemo(() => new Map(shifts.map((s) => [s.id, s.name])), [shifts]);

  const ready = preview?.rows.filter((r) => r.row && !r.duplicate) ?? [];
  const dups = preview?.rows.filter((r) => r.duplicate) ?? [];
  const bad = preview?.rows.filter((r) => !r.row) ?? [];
  const withWarn = ready.filter((r) => r.warnings.length > 0);

  function reset() {
    setTable(null);
    setSource('');
    setPasted('');
    setReadError(null);
    if (fileRef.current) fileRef.current.value = '';
  }

  async function readFile(file: File) {
    setReadError(null);
    const lower = file.name.toLowerCase();
    if (file.size > 5 * 1024 * 1024) return setReadError('O arquivo é grande demais (máximo 5 MB).');
    setReading(true);
    try {
      let t: string[][];
      if (lower.endsWith('.xlsx')) {
        const { readSheet } = await import('read-excel-file/browser');
        const data = await readSheet(file, { worker: false });
        t = data.map((row) => row.map(cellToText)).filter((r) => r.some((c) => c.trim() !== ''));
      } else if (lower.endsWith('.csv') || lower.endsWith('.txt') || lower.endsWith('.tsv')) {
        const buf = await file.arrayBuffer();
        // CSV do Excel brasileiro costuma vir em Windows-1252; tenta UTF-8 e cai para ele se aparecer caractere inválido.
        let text = new TextDecoder('utf-8').decode(buf);
        if (text.includes('�')) text = new TextDecoder('windows-1252').decode(buf);
        t = parseDelimited(text);
      } else if (lower.endsWith('.xls')) {
        return setReadError('Arquivos .xls antigos não são aceitos. No Excel, use Salvar como → Pasta de Trabalho do Excel (.xlsx) ou CSV.');
      } else {
        return setReadError('Envie um arquivo .xlsx ou .csv.');
      }
      if (t.length === 0) return setReadError('A planilha está vazia.');
      setTable(t);
      setSource(file.name);
    } catch {
      setReadError('Não consegui abrir este arquivo. Confira se é uma planilha .xlsx ou .csv válida.');
    } finally {
      setReading(false);
    }
  }

  function readPasted(text: string) {
    setPasted(text);
    setReadError(null);
    const t = parseDelimited(text);
    if (t.length === 0) return;
    setTable(t);
    setSource('texto colado');
  }

  function downloadTemplate() {
    const blob = new Blob([templateCsv(shifts.map((s) => s.name), canSeeSalary)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'modelo-equipe-escalvy.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  if (!preview) {
    return (
      <div className="form-stack">
        <div
          className={`dropzone${dragging ? ' on' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const f = e.dataTransfer.files?.[0];
            if (f) void readFile(f);
          }}
        >
          <div className="dz-icon" aria-hidden>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 16V4M7 9l5-5 5 5M5 20h14" />
            </svg>
          </div>
          <p className="dz-title">{reading ? 'Lendo a planilha…' : 'Arraste a planilha aqui'}</p>
          <p className="hint" style={{ textAlign: 'center' }}>Excel (.xlsx) ou CSV</p>
          <button type="button" className="btn primary" onClick={() => fileRef.current?.click()} disabled={reading}>
            Escolher arquivo
          </button>
          <input ref={fileRef} type="file" accept=".xlsx,.csv,.txt,.tsv" hidden aria-label="Arquivo da planilha" onChange={(e) => e.target.files?.[0] && void readFile(e.target.files[0])} />
        </div>

        {readError && (
          <div className="msg err" role="alert">
            {readError}
          </div>
        )}

        <div className="card">
          <h3>Ou copie e cole do Excel</h3>
          <p className="lead">Selecione as células na planilha, copie e cole aqui. Pode ter só a coluna de nomes.</p>
          <div className="field">
            <textarea
              className="input"
              rows={6}
              value={pasted}
              onChange={(e) => readPasted(e.target.value)}
              placeholder={'Nome\tFunção\tTurno\nAna Souza\tCaixa\tManhã\nBruno Lima\tVendedor\tTarde'}
              aria-label="Colar linhas da planilha"
            />
          </div>
        </div>

        <div className="card">
          <h3>Não tem planilha?</h3>
          <p className="lead">Baixe o modelo, preencha no Excel e envie de volta. Só a coluna Nome é obrigatória; as outras você completa se quiser.</p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="btn tint" onClick={downloadTemplate}>
              Baixar modelo (.csv)
            </button>
            <Link className="btn plain" href="/app/equipe/novo">
              Prefiro digitar
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const payload = JSON.stringify(ready.map((r) => r.row));

  return (
    <form action={action} className="form-stack">
      <input type="hidden" name="rows" value={payload} />

      <div className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div className="grow" style={{ flex: 1, minWidth: 180 }}>
            <h3 style={{ margin: 0 }}>{ready.length === 0 ? 'Nada para importar' : `${ready.length} ${ready.length === 1 ? 'pessoa pronta' : 'pessoas prontas'} para importar`}</h3>
            <p className="hint" style={{ padding: 0, marginTop: 4 }}>
              Lido de {source}
              {preview.hasHeader ? '' : ' · sem cabeçalho: usei a 1ª coluna como nome e a 2ª como função'}
            </p>
          </div>
          <button type="button" className="btn sm" onClick={reset}>
            Trocar
          </button>
        </div>
        <div className="chips" style={{ marginTop: 12 }}>
          {ready.length > 0 && <span className="pill ok">{ready.length} novas</span>}
          {withWarn.length > 0 && <span className="pill" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}>{withWarn.length} com campo ignorado</span>}
          {dups.length > 0 && <span className="pill">{dups.length} já cadastradas</span>}
          {bad.length > 0 && <span className="pill" style={{ background: 'var(--err-bg)', color: 'var(--err)' }}>{bad.length} com erro</span>}
        </div>
      </div>

      {preview.truncated && (
        <div className="msg warn" role="status">
          A planilha tem mais de 500 linhas. Importei só as 500 primeiras; depois envie o restante.
        </div>
      )}

      {withWarn.length > 0 && (
        <div className="msg info" role="status">
          Os campos com problema serão deixados em branco. Você corrige depois tocando no nome da pessoa.
        </div>
      )}

      <div className="list">
        {preview.rows.map((r) => (
          <PreviewItem key={r.line} r={r} shiftName={shiftName} />
        ))}
      </div>

      {state?.error && (
        <div className="msg err" role="alert">
          {state.error}
        </div>
      )}

      <div className="float-bar glass">
        <Link className="btn bar" href="/app/equipe">
          Cancelar
        </Link>
        <button className="btn primary" type="submit" disabled={pending || ready.length === 0}>
          {pending ? 'Importando…' : ready.length === 0 ? 'Nada a importar' : `Importar ${ready.length} ${ready.length === 1 ? 'pessoa' : 'pessoas'}`}
        </button>
      </div>
    </form>
  );
}

function PreviewItem({ r, shiftName }: { r: PreviewRow; shiftName: Map<string, string> }) {
  const row = r.row;
  const bits = row
    ? [
        row.job_title,
        row.preferred_shift_id ? shiftName.get(row.preferred_shift_id) : null,
        row.fixed_days_off.length ? `folga ${row.fixed_days_off.map((d) => DOW_SHORT[d]).join(', ')}` : null,
        row.is_apprentice ? 'aprendiz' : null,
        row.contract_weekly_hours ? `${row.contract_weekly_hours} h/sem` : null,
      ].filter(Boolean)
    : [];
  const status = r.error ? 'erro' : r.duplicate ? 'já existe' : r.warnings.length ? 'atenção' : 'ok';
  return (
    <div className="item imp-item" style={r.error || r.duplicate ? { opacity: 0.6 } : undefined}>
      <span className={`imp-dot ${status === 'ok' ? 'ok' : status === 'atenção' ? 'warn' : 'err'}`} aria-label={status} />
      <span className="grow">
        <span className="t" style={{ display: 'block' }}>{row ? row.name : `Linha ${r.line}`}</span>
        <span className="d" style={{ display: 'block' }}>
          {r.error ? `Linha ${r.line}: ${r.error}` : r.duplicate ? 'Já está na equipe, será ignorada' : bits.join(' · ') || 'Só o nome'}
        </span>
        {r.warnings.map((w) => (
          <span key={w} className="d" style={{ display: 'block', color: 'var(--warn)' }}>
            ⚠ {w}
          </span>
        ))}
      </span>
    </div>
  );
}

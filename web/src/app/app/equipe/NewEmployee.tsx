'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import EmployeeForm from './EmployeeForm';
import { bulkAddEmployees, type EmployeeState } from './actions';

export default function NewEmployee({ shifts, canSeeSalary }: { shifts: { id: string; name: string }[]; canSeeSalary: boolean }) {
  const [mode, setMode] = useState<'one' | 'many'>('one');
  const [state, action, pending] = useActionState<EmployeeState, FormData>(bulkAddEmployees, undefined);

  return (
    <div className="form-stack">
      <div className="seg full">
        <button type="button" className={mode === 'one' ? 'on' : ''} onClick={() => setMode('one')}>
          Um por vez
        </button>
        <button type="button" className={mode === 'many' ? 'on' : ''} onClick={() => setMode('many')}>
          Vários de uma vez
        </button>
      </div>

      {mode === 'one' ? (
        <EmployeeForm initial={{ active: true }} shifts={shifts} canSeeSalary={canSeeSalary} />
      ) : (
        <form action={action} className="form-stack">
          <div className="card">
            <h3>Cole os nomes</h3>
            <p className="lead">Um por linha. Se quiser, coloque a função depois de uma vírgula.</p>
            <div className="field">
              <textarea className="input" name="names" required rows={8} placeholder={'Ana Souza, Caixa\nBruno Lima, Vendedor\nCarla Dias'} aria-label="Nomes" autoFocus />
              <span className="hint">Depois você ajusta turno e folga de cada pessoa tocando no nome.</span>
            </div>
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
            <button className="btn primary" type="submit" disabled={pending}>
              {pending ? 'Adicionando…' : 'Adicionar todos'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

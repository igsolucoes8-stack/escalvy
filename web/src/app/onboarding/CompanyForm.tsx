'use client';

import { useActionState } from 'react';
import { createCompany, type FormState } from './actions';

export default function CompanyForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(createCompany, undefined);
  return (
    <form action={action} className="form-stack">
      <div className="field">
        <label htmlFor="company">Nome da empresa</label>
        <input id="company" className="input" name="name" required minLength={2} maxLength={120} autoFocus placeholder="Ex.: Mercado Boa Compra" />
      </div>
      <div className="field">
        <label htmlFor="activity">O que sua empresa faz?</label>
        <select id="activity" className="select" name="activity" defaultValue="comercio">
          <option value="comercio">Comércio (loja, mercado, farmácia…)</option>
          <option value="autorizada">Atividade com autorização permanente em feriados</option>
          <option value="industria">Indústria</option>
          <option value="servicos">Serviços (escritório, clínica, escola…)</option>
          <option value="outra">Outra</option>
        </select>
        <span className="hint">Isso define as regras de domingo e feriado. Dá para mudar depois.</span>
      </div>
      {state?.error && <div className="msg err" role="alert">{state.error}</div>}
      <button className="btn primary lg block" type="submit" disabled={pending}>
        {pending ? 'Criando…' : 'Criar empresa'}
      </button>
    </form>
  );
}

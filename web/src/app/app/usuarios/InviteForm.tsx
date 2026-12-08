'use client';

import { useActionState, useState } from 'react';
import { inviteUser, type InviteState } from './actions';

export default function InviteForm() {
  const [state, action, pending] = useActionState<InviteState, FormData>(inviteUser, undefined);
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (!state?.link) return;
    try {
      await navigator.clipboard.writeText(state.link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* a pessoa pode copiar manualmente do campo */
    }
  }

  return (
    <form action={action} className="form-stack">
      <div className="grid-2">
        <div className="field">
          <label htmlFor="inv-email">E-mail da pessoa</label>
          <input id="inv-email" className="input" type="email" inputMode="email" name="email" required placeholder="nome@empresa.com" autoComplete="off" />
        </div>
        <div className="field">
          <label htmlFor="inv-role">O que ela pode fazer</label>
          <select id="inv-role" className="select" name="role" defaultValue="manager">
            <option value="manager">Gerente: monta a escala</option>
            <option value="hr">RH: vê tudo e salários</option>
            <option value="admin">Administrador: tudo, menos o plano</option>
            <option value="employee">Funcionário: vê só a própria escala</option>
          </select>
        </div>
      </div>
      <button className="btn primary" type="submit" disabled={pending} style={{ justifySelf: 'start' }}>
        {pending ? 'Criando…' : 'Criar convite'}
      </button>
      {state?.error && (
        <div className="msg err" role="alert">
          {state.error}
        </div>
      )}
      {state?.ok && (
        <div className="msg ok" role="status">
          <div>{state.ok}</div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <input className="input" readOnly value={state.link ?? ''} aria-label="Link do convite" onFocus={(e) => e.currentTarget.select()} style={{ flex: '1 1 220px', fontSize: 14 }} />
            <button type="button" className="btn" onClick={copy}>
              {copied ? 'Copiado!' : 'Copiar'}
            </button>
            <a className="btn tint" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent('Você foi convidado para a escala da empresa: ' + (state.link ?? ''))}`}>
              WhatsApp
            </a>
          </div>
        </div>
      )}
    </form>
  );
}

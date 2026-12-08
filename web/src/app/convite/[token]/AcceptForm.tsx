'use client';

import { useActionState } from 'react';
import { acceptInvite, type AcceptState } from './actions';

export default function AcceptForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState<AcceptState, FormData>(acceptInvite.bind(null, token), undefined);
  return (
    <form action={action} className="form-stack">
      {state?.error && <div className="msg err" role="alert">{state.error}</div>}
      <button className="btn primary lg block" type="submit" disabled={pending}>
        {pending ? 'Entrando…' : 'Aceitar convite'}
      </button>
    </form>
  );
}

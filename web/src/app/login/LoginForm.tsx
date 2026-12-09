'use client';

import { useActionState, useState } from 'react';
import { signIn, signUp, type FormState } from './actions';

export default function LoginForm({ next, erro }: { next: string; erro?: string }) {
  const [mode, setMode] = useState<'entrar' | 'criar'>('entrar');
  const [signInState, signInAction, signInPending] = useActionState<FormState, FormData>(signIn, undefined);
  const [signUpState, signUpAction, signUpPending] = useActionState<FormState, FormData>(signUp, undefined);

  const state = mode === 'entrar' ? signInState : signUpState;
  const pending = mode === 'entrar' ? signInPending : signUpPending;

  return (
    <div className="auth-card">
      <div className="logo">E</div>
      <h1>Escalvy</h1>
      <p className="lead">{mode === 'entrar' ? 'Bem-vindo de volta.' : 'Monte a escala da sua equipe em minutos.'}</p>

      <div className="seg full" role="tablist" style={{ marginBottom: 22 }}>
        <button type="button" role="tab" aria-selected={mode === 'entrar'} className={mode === 'entrar' ? 'on' : ''} onClick={() => setMode('entrar')}>
          Entrar
        </button>
        <button type="button" role="tab" aria-selected={mode === 'criar'} className={mode === 'criar' ? 'on' : ''} onClick={() => setMode('criar')}>
          Criar conta
        </button>
      </div>

      {erro === 'link' && (
        <div className="msg err" style={{ marginBottom: 14 }}>
          O link de confirmação expirou ou já foi usado. Entre com e-mail e senha.
        </div>
      )}

      <form action={mode === 'entrar' ? signInAction : signUpAction} className="form-stack">
        <input type="hidden" name="next" value={next} />
        {mode === 'criar' && (
          <div className="field">
            <label htmlFor="name">Seu nome</label>
            <input id="name" className="input" name="name" autoComplete="name" required minLength={2} placeholder="Como devemos te chamar?" />
          </div>
        )}
        <div className="field">
          <label htmlFor="email">E-mail</label>
          <input id="email" className="input" type="email" name="email" autoComplete="email" inputMode="email" required placeholder="voce@empresa.com" />
        </div>
        <div className="field">
          <label htmlFor="password">Senha</label>
          <input id="password" className="input" type="password" name="password" autoComplete={mode === 'entrar' ? 'current-password' : 'new-password'} required minLength={mode === 'criar' ? 8 : undefined} placeholder={mode === 'criar' ? 'Pelo menos 8 caracteres' : 'Sua senha'} />
        </div>
        {state?.error && <div className="msg err" role="alert">{state.error}</div>}
        {state?.info && <div className="msg ok" role="status">{state.info}</div>}
        <button className="btn primary lg block" type="submit" disabled={pending}>
          {pending ? 'Aguarde…' : mode === 'entrar' ? 'Entrar' : 'Criar minha conta'}
        </button>
        {mode === 'criar' && (
          <p style={{ fontSize: 13, color: 'var(--mut)', textAlign: 'center', margin: 0 }}>
            Ao criar a conta você aceita os <a href="/termos" target="_blank" rel="noopener">Termos de uso</a> e a{' '}
            <a href="/privacidade" target="_blank" rel="noopener">Política de privacidade</a>.
          </p>
        )}
      </form>
    </div>
  );
}

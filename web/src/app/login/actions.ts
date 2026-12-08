'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { safeNext, traduzErroAuth } from '@/lib/util';

export type FormState = { error?: string; info?: string } | undefined;

export async function signIn(_prev: FormState, fd: FormData): Promise<FormState> {
  const email = String(fd.get('email') ?? '').trim();
  const password = String(fd.get('password') ?? '');
  if (!email || !password) return { error: 'Informe e-mail e senha.' };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: traduzErroAuth(error.message) };
  redirect(safeNext(fd.get('next')));
}

export async function signUp(_prev: FormState, fd: FormData): Promise<FormState> {
  const name = String(fd.get('name') ?? '').trim();
  const email = String(fd.get('email') ?? '').trim();
  const password = String(fd.get('password') ?? '');
  if (name.length < 2) return { error: 'Informe seu nome.' };
  if (!email) return { error: 'Informe seu e-mail.' };
  if (password.length < 8) return { error: 'A senha precisa ter pelo menos 8 caracteres.' };

  const h = await headers();
  const proto = h.get('x-forwarded-proto') ?? 'http';
  const origin = `${proto}://${h.get('host')}`;
  const next = safeNext(fd.get('next'));

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: name },
      emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}`,
    },
  });
  if (error) return { error: traduzErroAuth(error.message) };
  if (data.session) redirect(next); // confirmação de e-mail desligada: já entra
  return { info: 'Quase lá! Enviamos um link de confirmação para o seu e-mail. Abra o e-mail e clique no link para entrar.' };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect('/login');
}

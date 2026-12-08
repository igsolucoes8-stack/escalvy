import { redirect } from 'next/navigation';
import { getContext } from '@/lib/context';

export default async function AppHome() {
  const ctx = await getContext();
  redirect(ctx.role === 'employee' ? '/app/minha-escala' : '/app/escala');
}

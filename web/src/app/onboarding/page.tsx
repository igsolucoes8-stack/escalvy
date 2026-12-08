import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import CompanyForm from './CompanyForm';

export default async function OnboardingPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { count } = await supabase.from('memberships').select('id', { count: 'exact', head: true }).eq('user_id', user.id);
  if (count && count > 0) redirect('/app');

  return (
    <main className="center-page">
      <div className="auth-card">
        <div className="logo">E</div>
        <h1>Vamos criar a sua empresa</h1>
        <p className="lead">Leva menos de um minuto. Depois você cadastra a equipe e a IA monta a escala.</p>
        <CompanyForm />
      </div>
    </main>
  );
}

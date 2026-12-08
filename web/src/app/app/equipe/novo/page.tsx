import { redirect } from 'next/navigation';
import { getContext } from '@/lib/context';
import { createClient } from '@/lib/supabase/server';
import NewEmployee from '../NewEmployee';

export default async function NovoFuncionarioPage() {
  const ctx = await getContext();
  if (!ctx.canEditTeam) redirect('/app/equipe');
  const supabase = await createClient();
  const { data: shifts } = await supabase.from('shift_templates').select('id, name').eq('organization_id', ctx.orgId).order('sort_order');

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1 className="large-title">Adicionar à equipe</h1>
          <p className="sub">Só o nome já basta. O resto dá para completar depois.</p>
        </div>
      </div>
      <NewEmployee shifts={shifts ?? []} canSeeSalary={ctx.canSeeSalary} />
    </main>
  );
}

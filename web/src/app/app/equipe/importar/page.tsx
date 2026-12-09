import { redirect } from 'next/navigation';
import { getContext } from '@/lib/context';
import { createClient } from '@/lib/supabase/server';
import ImportEmployees from './ImportEmployees';

export default async function ImportarPage() {
  const ctx = await getContext();
  if (!ctx.canEditTeam) redirect('/app/equipe');
  const supabase = await createClient();
  const [shiftsR, empsR] = await Promise.all([
    supabase.from('shift_templates').select('id, name').eq('organization_id', ctx.orgId).order('sort_order'),
    supabase.from('employees').select('name').eq('organization_id', ctx.orgId),
  ]);

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1 className="large-title">Importar equipe</h1>
          <p className="sub">Envie a planilha que você já tem. O Escalvy cadastra todo mundo de uma vez.</p>
        </div>
      </div>
      <ImportEmployees shifts={shiftsR.data ?? []} existingNames={(empsR.data ?? []).map((e: { name: string }) => e.name)} canSeeSalary={ctx.canSeeSalary} />
    </main>
  );
}

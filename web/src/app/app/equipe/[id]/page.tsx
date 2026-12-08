/* eslint-disable @typescript-eslint/no-explicit-any */
import { notFound, redirect } from 'next/navigation';
import { getContext } from '@/lib/context';
import { createClient } from '@/lib/supabase/server';
import { UUID_RE } from '@/lib/mapping';
import EmployeeForm from '../EmployeeForm';

export default async function EditarFuncionarioPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getContext();
  if (!ctx.canEditTeam) redirect('/app/equipe');
  if (!UUID_RE.test(id)) notFound();

  const supabase = await createClient();
  const [empR, shiftsR, compR] = await Promise.all([
    supabase.from('employees').select('*').eq('id', id).eq('organization_id', ctx.orgId).maybeSingle(),
    supabase.from('shift_templates').select('id, name').eq('organization_id', ctx.orgId).order('sort_order'),
    ctx.canSeeSalary ? supabase.from('employee_compensation').select('monthly_salary, bank_balance_h').eq('employee_id', id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  if (!empR.data) notFound();
  const e: any = empR.data;
  const c: any = compR.data;

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1 className="large-title">{e.name}</h1>
          <p className="sub">{e.job_title || 'Edite os dados e as preferências.'}</p>
        </div>
      </div>
      <EmployeeForm
        initial={{
          id: e.id,
          name: e.name,
          job_title: e.job_title,
          email: e.email,
          phone: e.phone,
          sex: e.sex,
          birth_date: e.birth_date,
          contract_weekly_hours: e.contract_weekly_hours != null ? Number(e.contract_weekly_hours) : null,
          preferred_shift_id: e.preferred_shift_id,
          fixed_days_off: e.fixed_days_off ?? [],
          is_apprentice: e.is_apprentice,
          apprentice_primary_edu: e.apprentice_primary_edu,
          sunday_rotation_biweekly: e.sunday_rotation_biweekly,
          active: e.active,
          monthly_salary: c?.monthly_salary != null ? Number(c.monthly_salary) : null,
          bank_balance_h: c?.bank_balance_h != null ? Number(c.bank_balance_h) : 0,
        }}
        shifts={shiftsR.data ?? []}
        canSeeSalary={ctx.canSeeSalary}
      />
    </main>
  );
}

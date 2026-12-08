'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getContext } from '@/lib/context';
import { createClient } from '@/lib/supabase/server';
import { UUID_RE } from '@/lib/mapping';

export type EmployeeState = { error?: string } | undefined;

function num(v: FormDataEntryValue | null): number | null {
  const s = String(v ?? '').trim().replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export async function saveEmployee(_prev: EmployeeState, fd: FormData): Promise<EmployeeState> {
  const ctx = await getContext();
  if (!ctx.canEditTeam) return { error: 'Você não tem permissão para editar a equipe.' };

  const id = String(fd.get('id') ?? '');
  const name = String(fd.get('name') ?? '').trim();
  if (name.length < 1) return { error: 'Informe o nome.' };

  const sex = String(fd.get('sex') ?? '');
  const birth = String(fd.get('birth_date') ?? '');
  const contract = num(fd.get('contract_weekly_hours'));
  const preferred = String(fd.get('preferred_shift_id') ?? '');
  if (sex && sex !== 'F' && sex !== 'M') return { error: 'Sexo inválido.' };
  if (birth && !/^\d{4}-\d{2}-\d{2}$/.test(birth)) return { error: 'Data de nascimento inválida.' };
  if (contract != null && (contract < 1 || contract > 44)) return { error: 'A jornada contratual deve ficar entre 1 e 44 horas por semana.' };
  if (preferred && !UUID_RE.test(preferred)) return { error: 'Turno inválido.' };

  const days = fd.getAll('dow').map((d) => Number(d)).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);

  const supabase = await createClient();
  const { data: unit } = await supabase.from('units').select('id').eq('organization_id', ctx.orgId).order('created_at').limit(1).maybeSingle();

  const row = {
    organization_id: ctx.orgId,
    unit_id: ctx.unitId ?? unit?.id ?? null,
    name,
    job_title: String(fd.get('job_title') ?? '').trim() || null,
    email: String(fd.get('email') ?? '').trim() || null,
    phone: String(fd.get('phone') ?? '').trim() || null,
    sex: sex || null,
    birth_date: birth || null,
    contract_weekly_hours: contract,
    preferred_shift_id: preferred || null,
    fixed_days_off: days,
    is_apprentice: fd.get('is_apprentice') === 'on',
    apprentice_primary_edu: fd.get('apprentice_primary_edu') === 'on',
    sunday_rotation_biweekly: fd.get('sunday_rotation_biweekly') === 'on',
    active: id ? fd.get('active_flag') === 'on' : true,
  };

  let empId = id;
  if (id) {
    if (!UUID_RE.test(id)) return { error: 'Funcionário inválido.' };
    const { error } = await supabase.from('employees').update(row).eq('id', id).eq('organization_id', ctx.orgId);
    if (error) return { error: 'Não foi possível salvar.' };
  } else {
    const { data, error } = await supabase.from('employees').insert(row).select('id').single();
    if (error || !data) return { error: 'Não foi possível salvar.' };
    empId = data.id;
  }

  if (ctx.canSeeSalary) {
    const salary = num(fd.get('monthly_salary'));
    const bank = num(fd.get('bank_balance_h')) ?? 0;
    const { error } = await supabase
      .from('employee_compensation')
      .upsert({ employee_id: empId, organization_id: ctx.orgId, monthly_salary: salary, bank_balance_h: bank }, { onConflict: 'employee_id' });
    if (error) return { error: 'O funcionário foi salvo, mas o salário não. Tente de novo.' };
  }

  revalidatePath('/app/equipe');
  redirect('/app/equipe');
}

// Cadastro rápido: cole vários nomes de uma vez, um por linha ("Nome" ou "Nome, Função").
export async function bulkAddEmployees(_prev: EmployeeState, fd: FormData): Promise<EmployeeState> {
  const ctx = await getContext();
  if (!ctx.canEditTeam) return { error: 'Você não tem permissão para editar a equipe.' };

  const lines = String(fd.get('names') ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return { error: 'Cole pelo menos um nome.' };
  if (lines.length > 100) return { error: 'Use no máximo 100 linhas por vez.' };

  const supabase = await createClient();
  const { data: unit } = await supabase.from('units').select('id').eq('organization_id', ctx.orgId).order('created_at').limit(1).maybeSingle();

  const rows = lines.map((l) => {
    const [name, ...rest] = l.split(/\s*[,;\t]\s*|\s+[-–—]\s+/);
    return {
      organization_id: ctx.orgId,
      unit_id: ctx.unitId ?? unit?.id ?? null,
      name: name.trim().slice(0, 120),
      job_title: rest.join(' ').trim().slice(0, 80) || null,
    };
  });
  if (rows.some((r) => !r.name)) return { error: 'Alguma linha está sem nome.' };

  const { error } = await supabase.from('employees').insert(rows);
  if (error) return { error: 'Não foi possível salvar. Tente novamente.' };

  revalidatePath('/app/equipe');
  redirect('/app/equipe');
}

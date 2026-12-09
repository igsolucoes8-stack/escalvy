'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getContext } from '@/lib/context';
import { createClient } from '@/lib/supabase/server';
import { cleanImportRow, MAX_IMPORT_ROWS, norm } from '@/lib/import-employees';

export type ImportState = { error?: string } | undefined;

export async function importEmployees(_prev: ImportState, fd: FormData): Promise<ImportState> {
  const ctx = await getContext();
  if (!ctx.canEditTeam) return { error: 'Você não tem permissão para editar a equipe.' };

  let raw: unknown;
  try {
    raw = JSON.parse(String(fd.get('rows') ?? '[]'));
  } catch {
    return { error: 'Não consegui ler a planilha. Envie de novo.' };
  }
  if (!Array.isArray(raw) || raw.length === 0) return { error: 'Não há ninguém para importar.' };
  if (raw.length > MAX_IMPORT_ROWS) return { error: `Use no máximo ${MAX_IMPORT_ROWS} pessoas por vez.` };

  const supabase = await createClient();
  const [shiftsR, existingR, unitR] = await Promise.all([
    supabase.from('shift_templates').select('id').eq('organization_id', ctx.orgId),
    supabase.from('employees').select('name').eq('organization_id', ctx.orgId),
    supabase.from('units').select('id').eq('organization_id', ctx.orgId).order('created_at').limit(1).maybeSingle(),
  ]);
  if (shiftsR.error || existingR.error) return { error: 'Não foi possível conferir a equipe atual. Tente de novo.' };

  const validShifts = new Set((shiftsR.data ?? []).map((s: { id: string }) => s.id));
  const seen = new Set((existingR.data ?? []).map((e: { name: string }) => norm(e.name)));
  const unitId = ctx.unitId ?? unitR.data?.id ?? null;

  const rows = [];
  let skipped = 0;
  for (const item of raw) {
    const r = cleanImportRow(item, validShifts);
    if (!r || seen.has(norm(r.name))) {
      skipped++;
      continue;
    }
    seen.add(norm(r.name));
    rows.push(r);
  }
  if (rows.length === 0) return { error: 'Todas as pessoas já estavam cadastradas ou estavam inválidas.' };

  const { data: created, error } = await supabase
    .from('employees')
    .insert(
      rows.map((r) => ({
        organization_id: ctx.orgId,
        unit_id: unitId,
        name: r.name,
        job_title: r.job_title,
        email: r.email,
        phone: r.phone,
        sex: r.sex,
        birth_date: r.birth_date,
        contract_weekly_hours: r.contract_weekly_hours,
        preferred_shift_id: r.preferred_shift_id,
        fixed_days_off: r.fixed_days_off,
        is_apprentice: r.is_apprentice,
      })),
    )
    .select('id');
  if (error || !created || created.length !== rows.length) return { error: 'Não foi possível importar. Nada foi salvo pela metade? Confira a lista da equipe e tente de novo.' };

  if (ctx.canSeeSalary) {
    const comp = rows
      .map((r, i) => (r.monthly_salary != null ? { employee_id: created[i].id, organization_id: ctx.orgId, monthly_salary: r.monthly_salary, bank_balance_h: 0 } : null))
      .filter((c): c is NonNullable<typeof c> => c !== null);
    if (comp.length) {
      const { error: e2 } = await supabase.from('employee_compensation').upsert(comp, { onConflict: 'employee_id' });
      if (e2) redirect(`/app/equipe?importados=${rows.length}&ignorados=${skipped}&semsalario=1`);
    }
  }

  revalidatePath('/app/equipe');
  redirect(`/app/equipe?importados=${rows.length}&ignorados=${skipped}`);
}

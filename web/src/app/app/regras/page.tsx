/* eslint-disable @typescript-eslint/no-explicit-any */
import { redirect } from 'next/navigation';
import { getContext } from '@/lib/context';
import { createClient } from '@/lib/supabase/server';
import { rulesFromParams, toEngineShift } from '@/lib/mapping';
import RulesForm from './RulesForm';

export default async function RegrasPage() {
  const ctx = await getContext();
  if (ctx.role === 'employee') redirect('/app');
  const supabase = await createClient();

  const [ruleR, shiftsR] = await Promise.all([
    supabase.from('rule_sets').select('params, confirmed_at').eq('organization_id', ctx.orgId).eq('is_active', true).order('version', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('shift_templates').select('*').eq('organization_id', ctx.orgId).order('sort_order').order('name'),
  ]);

  const rules = rulesFromParams((ruleR.data as any)?.params, ctx.activity);
  const shifts = (shiftsR.data ?? []).map(toEngineShift);

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1 className="large-title">Regras</h1>
          <p className="sub">Já vem pronto. Ajuste só o que for diferente na sua empresa.</p>
        </div>
      </div>
      <RulesForm initialRules={rules} initialShifts={shifts} canEdit={ctx.canEditRules} />
    </main>
  );
}

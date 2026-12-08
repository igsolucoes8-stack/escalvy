-- Migração 0004
--  1. replace_assignments: grava a escala inteira numa única transação (apaga e insere juntos).
--     É SECURITY INVOKER: o RLS da tabela assignments continua valendo (escala publicada não aceita escrita).
--  2. create_organization passa a criar os turnos padrão (Manhã, Tarde, Intermediário).
-- Aplicada no projeto escala-inteligente em 08/12/2026.

create or replace function public.replace_assignments(p_schedule_id uuid, p_rows jsonb)
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  org uuid;
  n integer;
begin
  select organization_id into org from public.schedules where id = p_schedule_id;
  if org is null then
    raise exception 'Escala não encontrada.';
  end if;

  delete from public.assignments where schedule_id = p_schedule_id;

  insert into public.assignments (organization_id, schedule_id, employee_id, work_date, shift_id)
  select org, p_schedule_id, (r ->> 'employee_id')::uuid, (r ->> 'work_date')::date, nullif(r ->> 'shift_id', '')::uuid
  from jsonb_array_elements(p_rows) as r;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.replace_assignments(uuid, jsonb) from public, anon;
grant execute on function public.replace_assignments(uuid, jsonb) to authenticated;

create or replace function public.create_organization(p_name text, p_activity text default 'comercio')
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  org uuid;
begin
  if uid is null then raise exception 'Não autenticado.'; end if;
  insert into public.organizations (name, activity, created_by) values (p_name, p_activity, uid) returning id into org;
  insert into public.memberships (organization_id, user_id, role) values (org, uid, 'owner');
  insert into public.units (organization_id, name) values (org, 'Unidade principal');
  insert into public.rule_sets (organization_id, version, params, source_note)
  values (org, 1, '{}'::jsonb, 'Padrão inicial: EC 141/2026. Confirme a convenção coletiva da sua categoria.');
  insert into public.shift_templates (organization_id, name, start_time, end_time, break_minutes, min_people, sort_order) values
    (org, 'Manhã', '08:00', '17:00', 60, 2, 1),
    (org, 'Tarde', '13:00', '22:00', 60, 2, 2),
    (org, 'Intermediário', '10:00', '19:00', 60, 0, 3);
  return org;
end;
$$;

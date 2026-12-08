-- Migração 0002: ajustes apontados pelos verificadores do Supabase
--  1. Índices nas chaves estrangeiras que faltavam.
--  2. Políticas "for all" separadas em insert/update/delete, para que a leitura (select)
--     tenha uma única política por tabela (evita avaliar duas políticas em toda consulta).
-- Aplicada no projeto escala-inteligente (xonigrcrlkrcuvfsfkwj) em 08/12/2026.

create index if not exists organizations_created_by_idx on public.organizations (created_by);
create index if not exists schedules_created_by_idx on public.schedules (created_by);
create index if not exists schedules_published_by_idx on public.schedules (published_by);

-- units
drop policy units_write on public.units;
create policy units_insert on public.units for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin']::public.member_role[]));
create policy units_update on public.units for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.member_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin']::public.member_role[]));
create policy units_delete on public.units for delete to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.member_role[]));

-- employees
drop policy employees_write on public.employees;
create policy employees_insert on public.employees for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin', 'hr']::public.member_role[])
         or (private.has_role(organization_id, array['manager']::public.member_role[]) and private.can_see_unit(organization_id, unit_id)));
create policy employees_update on public.employees for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'hr']::public.member_role[])
         or (private.has_role(organization_id, array['manager']::public.member_role[]) and private.can_see_unit(organization_id, unit_id)))
  with check (private.has_role(organization_id, array['owner', 'admin', 'hr']::public.member_role[])
         or (private.has_role(organization_id, array['manager']::public.member_role[]) and private.can_see_unit(organization_id, unit_id)));
create policy employees_delete on public.employees for delete to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'hr']::public.member_role[])
         or (private.has_role(organization_id, array['manager']::public.member_role[]) and private.can_see_unit(organization_id, unit_id)));

-- shift_templates
drop policy shifts_write on public.shift_templates;
create policy shifts_insert on public.shift_templates for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin']::public.member_role[]));
create policy shifts_update on public.shift_templates for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.member_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin']::public.member_role[]));
create policy shifts_delete on public.shift_templates for delete to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.member_role[]));

-- rule_sets
drop policy rules_write on public.rule_sets;
create policy rules_insert on public.rule_sets for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin']::public.member_role[]));
create policy rules_update on public.rule_sets for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.member_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin']::public.member_role[]));
create policy rules_delete on public.rule_sets for delete to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.member_role[]));

-- holidays
drop policy holidays_write on public.holidays;
create policy holidays_insert on public.holidays for insert to authenticated
  with check (organization_id is not null and private.has_role(organization_id, array['owner', 'admin']::public.member_role[]));
create policy holidays_update on public.holidays for update to authenticated
  using (organization_id is not null and private.has_role(organization_id, array['owner', 'admin']::public.member_role[]))
  with check (organization_id is not null and private.has_role(organization_id, array['owner', 'admin']::public.member_role[]));
create policy holidays_delete on public.holidays for delete to authenticated
  using (organization_id is not null and private.has_role(organization_id, array['owner', 'admin']::public.member_role[]));

-- schedules
drop policy schedules_write on public.schedules;
create policy schedules_insert on public.schedules for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin']::public.member_role[])
         or (private.has_role(organization_id, array['manager']::public.member_role[]) and private.can_see_unit(organization_id, unit_id)));
create policy schedules_update on public.schedules for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.member_role[])
         or (private.has_role(organization_id, array['manager']::public.member_role[]) and private.can_see_unit(organization_id, unit_id)))
  with check (private.has_role(organization_id, array['owner', 'admin']::public.member_role[])
         or (private.has_role(organization_id, array['manager']::public.member_role[]) and private.can_see_unit(organization_id, unit_id)));
create policy schedules_delete on public.schedules for delete to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.member_role[])
         or (private.has_role(organization_id, array['manager']::public.member_role[]) and private.can_see_unit(organization_id, unit_id)));

-- assignments (escrita só em escala que ainda não foi publicada)
drop policy assignments_write on public.assignments;
create policy assignments_insert on public.assignments for insert to authenticated
  with check (exists (select 1 from public.schedules s
                 where s.id = assignments.schedule_id and s.status <> 'published'
                   and s.organization_id = assignments.organization_id
                   and (private.has_role(s.organization_id, array['owner', 'admin']::public.member_role[])
                        or (private.has_role(s.organization_id, array['manager']::public.member_role[]) and private.can_see_unit(s.organization_id, s.unit_id)))));
create policy assignments_update on public.assignments for update to authenticated
  using (exists (select 1 from public.schedules s
                 where s.id = assignments.schedule_id and s.status <> 'published'
                   and (private.has_role(s.organization_id, array['owner', 'admin']::public.member_role[])
                        or (private.has_role(s.organization_id, array['manager']::public.member_role[]) and private.can_see_unit(s.organization_id, s.unit_id)))))
  with check (exists (select 1 from public.schedules s
                 where s.id = assignments.schedule_id and s.status <> 'published'
                   and s.organization_id = assignments.organization_id
                   and (private.has_role(s.organization_id, array['owner', 'admin']::public.member_role[])
                        or (private.has_role(s.organization_id, array['manager']::public.member_role[]) and private.can_see_unit(s.organization_id, s.unit_id)))));
create policy assignments_delete on public.assignments for delete to authenticated
  using (exists (select 1 from public.schedules s
                 where s.id = assignments.schedule_id and s.status <> 'published'
                   and (private.has_role(s.organization_id, array['owner', 'admin']::public.member_role[])
                        or (private.has_role(s.organization_id, array['manager']::public.member_role[]) and private.can_see_unit(s.organization_id, s.unit_id)))));

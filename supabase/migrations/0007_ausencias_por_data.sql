-- Migração 0007: ausências por data (férias, atestado, "não pode trabalhar dia 15").
-- O motor trata cada data como folga obrigatória da pessoa, em qualquer escala que cubra o dia.
-- O motivo pode ser dado de saúde (atestado): só dono, admin, RH e gerente da unidade enxergam.

create table public.employee_absences (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  employee_id      uuid not null references public.employees (id) on delete cascade,
  day              date not null,
  reason           text check (reason is null or char_length(reason) <= 120),
  created_by       uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  unique (employee_id, day)
);
create index employee_absences_org_day_idx on public.employee_absences (organization_id, day);

alter table public.employee_absences enable row level security;

create policy absences_select on public.employee_absences for select to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'hr', 'manager']::public.member_role[]));
create policy absences_write on public.employee_absences for all to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'hr', 'manager']::public.member_role[]))
  with check (
    private.has_role(organization_id, array['owner', 'admin', 'hr', 'manager']::public.member_role[])
    and exists (select 1 from public.employees e where e.id = employee_id and e.organization_id = employee_absences.organization_id)
  );

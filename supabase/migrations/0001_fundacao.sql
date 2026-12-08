-- Escalvy — Migração 0001: fundação multiempresa
-- Estado: RASCUNHO. Ainda NÃO aplicado em nenhum projeto Supabase.
--
-- Princípios
--  1. Toda tabela de negócio tem organization_id e RLS ligada: um usuário só enxerga empresas em que tem vínculo.
--  2. Funções auxiliares ficam no schema "private" (não exposto pela API) e usam search_path vazio.
--  3. Dados de salário ficam em tabela separada, com política mais restrita.
--  4. A trilha de auditoria é só de inserção: não existe política de update nem delete.

create schema if not exists private;

-- ---------------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------------
create type public.member_role as enum ('owner', 'admin', 'manager', 'hr', 'employee');
create type public.schedule_status as enum ('draft', 'pending_approval', 'published', 'archived');

-- ---------------------------------------------------------------------------
-- Empresas, unidades, usuários e vínculos
-- ---------------------------------------------------------------------------
create table public.organizations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 2 and 120),
  cnpj        text,
  activity    text not null default 'comercio'
              check (activity in ('comercio', 'autorizada', 'industria', 'servicos', 'outra')),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);

create table public.units (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  name             text not null check (char_length(name) between 1 and 120),
  city             text,
  state            char(2),
  opening_hours    jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now()
);
create index units_org_idx on public.units (organization_id);

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text,
  created_at  timestamptz not null default now()
);

create table public.memberships (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  user_id          uuid not null references auth.users (id) on delete cascade,
  role             public.member_role not null,
  unit_id          uuid references public.units (id) on delete set null, -- gerente de uma unidade específica
  created_at       timestamptz not null default now(),
  unique (organization_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id);
create index memberships_org_idx on public.memberships (organization_id);

create table public.invitations (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  email            text not null check (position('@' in email) > 1),
  role             public.member_role not null check (role <> 'owner'),
  unit_id          uuid references public.units (id) on delete set null,
  token            uuid not null unique default gen_random_uuid(),
  invited_by       uuid references auth.users (id) on delete set null,
  expires_at       timestamptz not null default (now() + interval '7 days'),
  accepted_at      timestamptz,
  created_at       timestamptz not null default now()
);
create index invitations_org_idx on public.invitations (organization_id);

-- ---------------------------------------------------------------------------
-- Funções auxiliares de segurança (schema private)
-- ---------------------------------------------------------------------------
create function private.is_member(org uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.organization_id = org and m.user_id = (select auth.uid())
  );
$$;

create function private.has_role(org uuid, roles public.member_role[]) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.organization_id = org and m.user_id = (select auth.uid()) and m.role = any (roles)
  );
$$;

-- Gerente só enxerga a própria unidade; os demais papéis enxergam todas.
create function private.can_see_unit(org uuid, unit uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.organization_id = org and m.user_id = (select auth.uid())
      and (m.role in ('owner', 'admin', 'hr')
           or (m.role = 'manager' and (m.unit_id is null or m.unit_id = unit)))
  );
$$;

revoke all on function private.is_member(uuid) from public, anon;
revoke all on function private.has_role(uuid, public.member_role[]) from public, anon;
revoke all on function private.can_see_unit(uuid, uuid) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_member(uuid) to authenticated;
grant execute on function private.has_role(uuid, public.member_role[]) to authenticated;
grant execute on function private.can_see_unit(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Equipe
-- ---------------------------------------------------------------------------
create table public.employees (
  id                        uuid primary key default gen_random_uuid(),
  organization_id           uuid not null references public.organizations (id) on delete cascade,
  unit_id                   uuid references public.units (id) on delete set null,
  user_id                   uuid references auth.users (id) on delete set null, -- login do funcionário (portal)
  name                      text not null check (char_length(name) between 1 and 120),
  job_title                 text,
  email                     text,
  phone                     text,
  sex                       char(1) check (sex in ('F', 'M')),            -- só usado onde a lei diferencia (CLT art. 386)
  birth_date                date,                                        -- menor de 18 (CLT arts. 404 e 411-413)
  contract_weekly_hours     numeric(4, 1) check (contract_weekly_hours between 1 and 44),
  preferred_shift_id        uuid,
  fixed_days_off            smallint[] not null default '{}',             -- 0 = domingo ... 6 = sábado
  is_apprentice             boolean not null default false,
  apprentice_primary_edu    boolean not null default false,
  sunday_rotation_biweekly  boolean not null default false,
  active                    boolean not null default true,
  created_at                timestamptz not null default now()
);
create index employees_org_idx on public.employees (organization_id);
create index employees_unit_idx on public.employees (unit_id);
create index employees_user_idx on public.employees (user_id);

-- Salário separado: só dono, admin e RH.
create table public.employee_compensation (
  employee_id      uuid primary key references public.employees (id) on delete cascade,
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  monthly_salary   numeric(12, 2) check (monthly_salary >= 0),
  bank_balance_h   numeric(7, 2) not null default 0
);
create index employee_compensation_org_idx on public.employee_compensation (organization_id);

-- ---------------------------------------------------------------------------
-- Turnos, cobertura, regras e feriados
-- ---------------------------------------------------------------------------
create table public.shift_templates (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  name             text not null,
  start_time       time not null,
  end_time         time not null,
  break_minutes    smallint not null default 60 check (break_minutes between 0 and 240),
  min_people       smallint not null default 0 check (min_people >= 0),
  sort_order       smallint not null default 0
);
create index shift_templates_org_idx on public.shift_templates (organization_id);

-- Conjunto de regras da empresa, versionado. Os parâmetros espelham o motor (engine).
create table public.rule_sets (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  version          integer not null,
  params           jsonb not null,
  source_note      text,
  confirmed_by     uuid references auth.users (id) on delete set null, -- quem declarou ter revisado a convenção coletiva
  confirmed_at     timestamptz,
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  unique (organization_id, version)
);
create index rule_sets_org_idx on public.rule_sets (organization_id);

-- organization_id nulo = feriado nacional, visível para todos os usuários autenticados.
create table public.holidays (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid references public.organizations (id) on delete cascade,
  unit_id          uuid references public.units (id) on delete cascade,
  holiday_date     date not null,
  name             text not null,
  scope            text not null default 'empresa' check (scope in ('nacional', 'estadual', 'municipal', 'empresa'))
);
create index holidays_org_idx on public.holidays (organization_id, holiday_date);

-- ---------------------------------------------------------------------------
-- Escalas
-- ---------------------------------------------------------------------------
create table public.schedules (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  unit_id          uuid references public.units (id) on delete set null,
  start_date       date not null,
  weeks            smallint not null default 4 check (weeks between 1 and 6),
  status           public.schedule_status not null default 'draft',
  version          integer not null default 1,
  rule_set_id      uuid references public.rule_sets (id) on delete set null,
  created_by       uuid references auth.users (id) on delete set null,
  published_by     uuid references auth.users (id) on delete set null,
  published_at     timestamptz,
  created_at       timestamptz not null default now(),
  check (extract(isodow from start_date) = 1) -- o período começa numa segunda-feira
);
create index schedules_org_idx on public.schedules (organization_id, start_date);

create table public.assignments (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  schedule_id      uuid not null references public.schedules (id) on delete cascade,
  employee_id      uuid not null references public.employees (id) on delete cascade,
  work_date        date not null,
  shift_id         uuid references public.shift_templates (id) on delete set null, -- nulo = folga
  unique (schedule_id, employee_id, work_date)
);
create index assignments_org_idx on public.assignments (organization_id);
create index assignments_schedule_idx on public.assignments (schedule_id);
create index assignments_employee_idx on public.assignments (employee_id, work_date);

-- Fotografia da conformidade no momento da publicação (prova do que foi validado).
create table public.compliance_snapshots (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  schedule_id      uuid not null references public.schedules (id) on delete cascade,
  status           text not null check (status in ('invalido', 'pendente', 'valido')),
  violations       jsonb not null default '[]'::jsonb,
  justification    text,
  created_by       uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now()
);
create index compliance_snapshots_org_idx on public.compliance_snapshots (organization_id);
create index compliance_snapshots_schedule_idx on public.compliance_snapshots (schedule_id);

-- ---------------------------------------------------------------------------
-- Auditoria (somente inserção)
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id               bigint generated always as identity primary key,
  organization_id  uuid references public.organizations (id) on delete cascade,
  actor_id         uuid,
  action           text not null,
  table_name       text not null,
  record_id        text,
  old_data         jsonb,
  new_data         jsonb,
  created_at       timestamptz not null default now()
);
create index audit_log_org_idx on public.audit_log (organization_id, created_at desc);

create function private.audit() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  org uuid;
  rec jsonb := to_jsonb(coalesce(new, old));
begin
  org := coalesce((rec ->> 'organization_id')::uuid,
                  case when tg_table_name = 'organizations' then (rec ->> 'id')::uuid end);
  insert into public.audit_log (organization_id, actor_id, action, table_name, record_id, old_data, new_data)
  values (org, (select auth.uid()), tg_op, tg_table_name, rec ->> 'id',
          case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end);
  return coalesce(new, old);
end;
$$;
revoke all on function private.audit() from public, anon, authenticated;

create trigger audit_employees  after insert or update or delete on public.employees   for each row execute function private.audit();
create trigger audit_schedules  after insert or update or delete on public.schedules   for each row execute function private.audit();
create trigger audit_members    after insert or update or delete on public.memberships for each row execute function private.audit();
create trigger audit_rule_sets  after insert or update or delete on public.rule_sets   for each row execute function private.audit();

-- Não deixar a empresa sem dono.
create function private.keep_one_owner() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (tg_op = 'DELETE' and old.role = 'owner')
     or (tg_op = 'UPDATE' and old.role = 'owner' and new.role <> 'owner') then
    if not exists (select 1 from public.memberships m
                   where m.organization_id = old.organization_id and m.role = 'owner' and m.id <> old.id) then
      -- permite a exclusão em cascata da própria empresa
      if exists (select 1 from public.organizations o where o.id = old.organization_id) then
        raise exception 'A empresa precisa de pelo menos um dono.';
      end if;
    end if;
  end if;
  return coalesce(new, old);
end;
$$;
revoke all on function private.keep_one_owner() from public, anon, authenticated;
create trigger memberships_keep_one_owner before update or delete on public.memberships
  for each row execute function private.keep_one_owner();

-- ---------------------------------------------------------------------------
-- Novo usuário => perfil
-- ---------------------------------------------------------------------------
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)));
  return new;
end;
$$;
revoke all on function private.handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------------------------------------------------------------------------
-- RPCs expostas (somente para usuários autenticados)
-- ---------------------------------------------------------------------------
create function public.create_organization(p_name text, p_activity text default 'comercio')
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
  return org;
end;
$$;

create function public.accept_invitation(p_token uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  inv public.invitations;
  mail text := lower(coalesce((select auth.jwt()) ->> 'email', ''));
begin
  if uid is null then raise exception 'Não autenticado.'; end if;
  select * into inv from public.invitations where token = p_token for update;
  if not found or inv.accepted_at is not null or inv.expires_at < now() then
    raise exception 'Convite inválido ou expirado.';
  end if;
  if lower(inv.email) <> mail then
    raise exception 'Este convite foi enviado para outro e-mail.';
  end if;
  insert into public.memberships (organization_id, user_id, role, unit_id)
  values (inv.organization_id, uid, inv.role, inv.unit_id)
  on conflict (organization_id, user_id) do update set role = excluded.role, unit_id = excluded.unit_id;
  update public.invitations set accepted_at = now() where id = inv.id;
  return inv.organization_id;
end;
$$;

revoke all on function public.create_organization(text, text) from public, anon;
revoke all on function public.accept_invitation(uuid) from public, anon;
grant execute on function public.create_organization(text, text) to authenticated;
grant execute on function public.accept_invitation(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.organizations          enable row level security;
alter table public.units                  enable row level security;
alter table public.profiles               enable row level security;
alter table public.memberships            enable row level security;
alter table public.invitations            enable row level security;
alter table public.employees              enable row level security;
alter table public.employee_compensation  enable row level security;
alter table public.shift_templates        enable row level security;
alter table public.rule_sets              enable row level security;
alter table public.holidays               enable row level security;
alter table public.schedules              enable row level security;
alter table public.assignments            enable row level security;
alter table public.compliance_snapshots   enable row level security;
alter table public.audit_log              enable row level security;

-- Empresas: membro lê; dono e admin alteram. A criação é pela RPC create_organization.
create policy org_select on public.organizations for select to authenticated
  using (private.is_member(id));
create policy org_update on public.organizations for update to authenticated
  using (private.has_role(id, array['owner', 'admin']::public.member_role[]))
  with check (private.has_role(id, array['owner', 'admin']::public.member_role[]));
create policy org_delete on public.organizations for delete to authenticated
  using (private.has_role(id, array['owner']::public.member_role[]));

-- Unidades
create policy units_select on public.units for select to authenticated
  using (private.is_member(organization_id));
create policy units_write on public.units for all to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.member_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin']::public.member_role[]));

-- Perfis: o próprio usuário lê e edita o seu; colegas de empresa leem o nome.
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid())
         or exists (select 1 from public.memberships a
                    join public.memberships b on a.organization_id = b.organization_id
                    where a.user_id = (select auth.uid()) and b.user_id = profiles.id));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Vínculos: membro vê a equipe de usuários; dono e admin gerenciam.
create policy memberships_select on public.memberships for select to authenticated
  using (user_id = (select auth.uid()) or private.is_member(organization_id));
create policy memberships_insert on public.memberships for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin']::public.member_role[]) and role <> 'owner');
create policy memberships_update on public.memberships for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.member_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin']::public.member_role[])
              and (role <> 'owner' or private.has_role(organization_id, array['owner']::public.member_role[])));
create policy memberships_delete on public.memberships for delete to authenticated
  using (user_id = (select auth.uid())
         or private.has_role(organization_id, array['owner', 'admin']::public.member_role[]));

-- Convites: dono e admin
create policy invitations_all on public.invitations for all to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.member_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin']::public.member_role[]));

-- Funcionários: dono, admin e RH veem todos; gerente vê a unidade; funcionário vê só o próprio cadastro.
create policy employees_select on public.employees for select to authenticated
  using (private.can_see_unit(organization_id, unit_id) or user_id = (select auth.uid()));
create policy employees_write on public.employees for all to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'hr']::public.member_role[])
         or (private.has_role(organization_id, array['manager']::public.member_role[]) and private.can_see_unit(organization_id, unit_id)))
  with check (private.has_role(organization_id, array['owner', 'admin', 'hr']::public.member_role[])
         or (private.has_role(organization_id, array['manager']::public.member_role[]) and private.can_see_unit(organization_id, unit_id)));

-- Salário e banco de horas: dono, admin e RH
create policy comp_all on public.employee_compensation for all to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'hr']::public.member_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin', 'hr']::public.member_role[]));

-- Turnos e regras: membros leem; dono e admin escrevem
create policy shifts_select on public.shift_templates for select to authenticated
  using (private.is_member(organization_id));
create policy shifts_write on public.shift_templates for all to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.member_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin']::public.member_role[]));

create policy rules_select on public.rule_sets for select to authenticated
  using (private.is_member(organization_id));
create policy rules_write on public.rule_sets for all to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.member_role[]))
  with check (private.has_role(organization_id, array['owner', 'admin']::public.member_role[]));

-- Feriados: nacionais (sem empresa) para todos; os da empresa só para membros
create policy holidays_select on public.holidays for select to authenticated
  using (organization_id is null or private.is_member(organization_id));
create policy holidays_write on public.holidays for all to authenticated
  using (organization_id is not null and private.has_role(organization_id, array['owner', 'admin']::public.member_role[]))
  with check (organization_id is not null and private.has_role(organization_id, array['owner', 'admin']::public.member_role[]));

-- Escalas: gerente vê e edita a unidade; funcionário só vê escala publicada
create policy schedules_select on public.schedules for select to authenticated
  using (private.can_see_unit(organization_id, unit_id)
         or (status = 'published' and private.is_member(organization_id)));
create policy schedules_write on public.schedules for all to authenticated
  using (private.has_role(organization_id, array['owner', 'admin']::public.member_role[])
         or (private.has_role(organization_id, array['manager']::public.member_role[]) and private.can_see_unit(organization_id, unit_id)))
  with check (private.has_role(organization_id, array['owner', 'admin']::public.member_role[])
         or (private.has_role(organization_id, array['manager']::public.member_role[]) and private.can_see_unit(organization_id, unit_id)));

create policy assignments_select on public.assignments for select to authenticated
  using (exists (select 1 from public.schedules s
                 where s.id = assignments.schedule_id
                   and (private.can_see_unit(s.organization_id, s.unit_id)
                        or (s.status = 'published'
                            and exists (select 1 from public.employees e
                                        where e.id = assignments.employee_id and e.user_id = (select auth.uid()))))));
create policy assignments_write on public.assignments for all to authenticated
  using (exists (select 1 from public.schedules s
                 where s.id = assignments.schedule_id and s.status <> 'published'
                   and (private.has_role(s.organization_id, array['owner', 'admin']::public.member_role[])
                        or (private.has_role(s.organization_id, array['manager']::public.member_role[]) and private.can_see_unit(s.organization_id, s.unit_id)))))
  with check (exists (select 1 from public.schedules s
                 where s.id = assignments.schedule_id and s.status <> 'published'
                   and s.organization_id = assignments.organization_id
                   and (private.has_role(s.organization_id, array['owner', 'admin']::public.member_role[])
                        or (private.has_role(s.organization_id, array['manager']::public.member_role[]) and private.can_see_unit(s.organization_id, s.unit_id)))));

-- Fotografias de conformidade: gestores leem e gravam; ninguém altera ou apaga
create policy snapshots_select on public.compliance_snapshots for select to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'manager', 'hr']::public.member_role[]));
create policy snapshots_insert on public.compliance_snapshots for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'admin', 'manager']::public.member_role[]));

-- Auditoria: dono, admin e RH leem; ninguém escreve pela API (só os gatilhos)
create policy audit_select on public.audit_log for select to authenticated
  using (organization_id is not null and private.has_role(organization_id, array['owner', 'admin', 'hr']::public.member_role[]));

-- A API anônima não enxerga nada.
revoke all on all tables in schema public from anon;

-- Migração 0005: integridade entre empresas e controle de publicação.
--  1. replace_assignments confere que funcionários e turnos pertencem à mesma empresa da escala
--     (a chave estrangeira sozinha aceitaria ids de outra empresa).
--  2. Só dono e administrador publicam ou reabrem uma escala. Gerente envia para aprovação.
--     A regra fica no banco, então vale mesmo para quem chamar a API direto.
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

  if exists (
    select 1 from jsonb_array_elements(p_rows) as r
    where not exists (select 1 from public.employees e
                      where e.id = (r ->> 'employee_id')::uuid and e.organization_id = org)
  ) then
    raise exception 'Há funcionário que não pertence a esta empresa.';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_rows) as r
    where nullif(r ->> 'shift_id', '') is not null
      and not exists (select 1 from public.shift_templates t
                      where t.id = (r ->> 'shift_id')::uuid and t.organization_id = org)
  ) then
    raise exception 'Há turno que não pertence a esta empresa.';
  end if;

  delete from public.assignments where schedule_id = p_schedule_id;

  insert into public.assignments (organization_id, schedule_id, employee_id, work_date, shift_id)
  select org, p_schedule_id, (r ->> 'employee_id')::uuid, (r ->> 'work_date')::date, nullif(r ->> 'shift_id', '')::uuid
  from jsonb_array_elements(p_rows) as r;
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function private.guard_publish() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status
     and (new.status = 'published' or old.status = 'published') then
    if not private.has_role(new.organization_id, array['owner', 'admin']::public.member_role[]) then
      raise exception 'Só dono ou administrador pode publicar ou reabrir uma escala.';
    end if;
  end if;
  if tg_op = 'INSERT' and new.status = 'published' then
    raise exception 'Uma escala nova começa como rascunho.';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_publish() from public, anon, authenticated;

create trigger schedules_guard_publish before insert or update on public.schedules
  for each row execute function private.guard_publish();

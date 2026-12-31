-- Migração 0008: alterações feitas pelo assistente de IA (proposta -> confirmação -> desfazer).
-- É o registro de auditoria do que a IA mudou e a base do botão Desfazer.
--  * A IA só propõe (status 'proposed'). Nada é gravado nas tabelas da empresa até o usuário confirmar.
--  * As alterações propostas não podem ser reescritas depois; o status só anda para a frente.
--  * Não há política de delete: o histórico não se apaga pela aplicação.

create table public.ai_changes (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  actor_id         uuid not null default auth.uid(),
  request          text not null check (char_length(request) <= 600),
  summary          jsonb not null default '[]'::jsonb,
  changes          jsonb not null default '[]'::jsonb,
  cells            jsonb not null default '[]'::jsonb,
  period_start     date,
  status           text not null default 'proposed' check (status in ('proposed', 'applied', 'undone')),
  created_at       timestamptz not null default now(),
  applied_at       timestamptz,
  undone_at        timestamptz,
  check (pg_column_size(changes) <= 200000 and pg_column_size(cells) <= 200000 and pg_column_size(summary) <= 100000)
);
create index ai_changes_org_idx on public.ai_changes (organization_id, created_at desc);

alter table public.ai_changes enable row level security;
revoke all on public.ai_changes from anon, authenticated;
grant select, insert, update on public.ai_changes to authenticated;

-- Quem fez vê e atualiza as próprias; dono e admin veem todas da empresa (valores podem ter salário).
create policy ai_changes_select on public.ai_changes for select to authenticated
  using (private.is_member(organization_id)
         and (actor_id = (select auth.uid()) or private.has_role(organization_id, array['owner', 'admin']::public.member_role[])));
create policy ai_changes_insert on public.ai_changes for insert to authenticated
  with check (actor_id = (select auth.uid()) and status = 'proposed'
              and private.has_role(organization_id, array['owner', 'admin', 'hr', 'manager']::public.member_role[]));
create policy ai_changes_update on public.ai_changes for update to authenticated
  using (private.has_role(organization_id, array['owner', 'admin', 'hr', 'manager']::public.member_role[])
         and (actor_id = (select auth.uid()) or private.has_role(organization_id, array['owner', 'admin']::public.member_role[])))
  with check (private.has_role(organization_id, array['owner', 'admin', 'hr', 'manager']::public.member_role[]));

create function private.guard_ai_changes() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.organization_id <> old.organization_id or new.actor_id <> old.actor_id or new.request <> old.request
     or new.summary <> old.summary or new.changes <> old.changes or new.created_at <> old.created_at
     or new.period_start is distinct from old.period_start then
    raise exception 'O registro de uma alteração da IA não pode ser reescrito.';
  end if;
  if not ((old.status = 'proposed' and new.status = 'applied') or (old.status = 'applied' and new.status = 'undone')) then
    raise exception 'Mudança de situação inválida.';
  end if;
  -- as células da escala só são gravadas na confirmação
  if old.status <> 'proposed' and new.cells <> old.cells then
    raise exception 'O registro de uma alteração da IA não pode ser reescrito.';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_ai_changes() from public, anon, authenticated;
create trigger ai_changes_guard before update on public.ai_changes
  for each row execute function private.guard_ai_changes();

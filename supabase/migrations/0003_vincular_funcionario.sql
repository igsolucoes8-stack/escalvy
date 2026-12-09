-- Ao aceitar o convite, liga o login ao cadastro do funcionário que tem o mesmo e-mail.
-- Sem isso, "Minha escala" nunca encontrava a pessoa (employees.user_id ficava vazio).
create or replace function public.accept_invitation(p_token uuid) returns uuid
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
  -- o dono nunca perde o papel por causa de um convite
  insert into public.memberships (organization_id, user_id, role, unit_id)
  values (inv.organization_id, uid, inv.role, inv.unit_id)
  on conflict (organization_id, user_id) do update set role = excluded.role, unit_id = excluded.unit_id
  where public.memberships.role <> 'owner';

  -- vínculo com o cadastro do funcionário (mesmo e-mail, ainda sem login e sem dono)
  update public.employees
     set user_id = uid
   where organization_id = inv.organization_id
     and user_id is null
     and lower(btrim(email)) = mail
     and not exists (select 1 from public.employees e2 where e2.organization_id = inv.organization_id and e2.user_id = uid);

  update public.invitations set accepted_at = now() where id = inv.id;
  return inv.organization_id;
end;
$$;

revoke all on function public.accept_invitation(uuid) from public, anon;
grant execute on function public.accept_invitation(uuid) to authenticated;

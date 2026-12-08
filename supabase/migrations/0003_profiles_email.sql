-- Migração 0003: e-mail no perfil (a tela de usuários precisa mostrar quem é cada pessoa da empresa).
-- O e-mail fica visível só para colegas da mesma empresa, pela política profiles_select já existente.
-- Aplicada no projeto escala-inteligente em 08/12/2026.

alter table public.profiles add column if not exists email text;

update public.profiles p set email = u.email from auth.users u where u.id = p.id and p.email is null;

create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)), new.email);
  return new;
end;
$$;

-- Teste das travas de integridade e publicação (migrações 0004 a 0006).
-- Roda numa transação desfeita no final (o "erro" RESULTADO é proposital e traz o relatório).
-- Critério: cada linha termina com [esperado ...]; qualquer divergência reprova a migração.

do $$
declare
  uA uuid := gen_random_uuid(); uB uuid := gen_random_uuid(); uM uuid := gen_random_uuid();
  orgA uuid; orgB uuid; unitA uuid; empA uuid; empB uuid; shiftB uuid; schA uuid;
  out text := ''; ok boolean; n int;
begin
  insert into auth.users (id, aud, role, email) values
    (uA, 'authenticated', 'authenticated', 'a2@teste.com'),
    (uB, 'authenticated', 'authenticated', 'b2@teste.com'),
    (uM, 'authenticated', 'authenticated', 'm2@teste.com');

  -- Empresa A (dono A) e empresa B (dono B)
  perform set_config('request.jwt.claims', json_build_object('sub', uA, 'role', 'authenticated', 'email', 'a2@teste.com')::text, true);
  execute 'set local role authenticated';
  orgA := public.create_organization('Loja A2', 'comercio');
  select id into unitA from public.units where organization_id = orgA limit 1;
  select count(*) into n from public.shift_templates where organization_id = orgA;
  out := out || 'Turnos padrão criados na empresa nova: ' || n || ' [esperado 3]' || E'\n';
  insert into public.employees (organization_id, unit_id, name) values (orgA, unitA, 'Maria A') returning id into empA;
  insert into public.schedules (organization_id, unit_id, start_date) values (orgA, unitA, date '2026-12-14') returning id into schA;

  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', uB, 'role', 'authenticated', 'email', 'b2@teste.com')::text, true);
  execute 'set local role authenticated';
  orgB := public.create_organization('Loja B2', 'servicos');
  insert into public.employees (organization_id, name) values (orgB, 'João B') returning id into empB;
  select id into shiftB from public.shift_templates where organization_id = orgB limit 1;

  -- A tenta gravar na escala dela um funcionário e um turno da empresa B
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', uA, 'role', 'authenticated', 'email', 'a2@teste.com')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.replace_assignments(schA, jsonb_build_array(jsonb_build_object('employee_id', empB, 'work_date', '2026-12-14', 'shift_id', null)));
    ok := true;
  exception when others then ok := false; end;
  out := out || 'Gravou funcionário de outra empresa: ' || ok || ' [esperado false]' || E'\n';
  begin
    perform public.replace_assignments(schA, jsonb_build_array(jsonb_build_object('employee_id', empA, 'work_date', '2026-12-14', 'shift_id', shiftB)));
    ok := true;
  exception when others then ok := false; end;
  out := out || 'Gravou turno de outra empresa: ' || ok || ' [esperado false]' || E'\n';
  n := public.replace_assignments(schA, jsonb_build_array(jsonb_build_object('employee_id', empA, 'work_date', '2026-12-14', 'shift_id', null)));
  out := out || 'Gravou escala válida: ' || n || ' linha(s) [esperado 1]' || E'\n';
  n := public.replace_assignments(schA, '[]'::jsonb);
  out := out || 'Regravar vazio apaga tudo: ' || n || ' linha(s) [esperado 0]' || E'\n';

  -- B não consegue gravar na escala da A
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', uB, 'role', 'authenticated', 'email', 'b2@teste.com')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.replace_assignments(schA, '[]'::jsonb); ok := true;
  exception when others then ok := false; end;
  out := out || 'Dono de outra empresa regravou a escala da A: ' || ok || ' [esperado false]' || E'\n';

  -- Gerente da A não publica; dono publica; gerente não reabre
  execute 'reset role';
  insert into public.memberships (organization_id, user_id, role) values (orgA, uM, 'manager');
  perform set_config('request.jwt.claims', json_build_object('sub', uM, 'role', 'authenticated', 'email', 'm2@teste.com')::text, true);
  execute 'set local role authenticated';
  begin
    update public.schedules set status = 'published' where id = schA; ok := true;
  exception when others then ok := false; end;
  out := out || 'Gerente publicou: ' || ok || ' [esperado false]' || E'\n';
  update public.schedules set status = 'pending_approval' where id = schA; get diagnostics n = row_count;
  out := out || 'Gerente enviou para aprovação: linhas=' || n || ' [esperado 1]' || E'\n';

  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', uA, 'role', 'authenticated', 'email', 'a2@teste.com')::text, true);
  execute 'set local role authenticated';
  update public.schedules set status = 'published' where id = schA; get diagnostics n = row_count;
  out := out || 'Dono publicou: linhas=' || n || ' [esperado 1]' || E'\n';
  begin
    insert into public.schedules (organization_id, unit_id, start_date, status) values (orgA, unitA, date '2026-12-21', 'published'); ok := true;
  exception when others then ok := false; end;
  out := out || 'Criou escala nova já publicada: ' || ok || ' [esperado false]' || E'\n';

  -- Exclusão da empresa pelo dono
  begin
    delete from public.organizations where id = orgA; ok := true;
  exception when others then ok := false; out := out || sqlerrm || E'\n'; end;
  select count(*) into n from public.employees where organization_id = orgA;
  out := out || 'Dono excluiu a empresa: ' || ok || ' | funcionários restantes: ' || n || ' [esperado true | 0]' || E'\n';

  execute 'reset role';
  raise exception E'RESULTADO DOS TESTES (transação desfeita):\n%', out;
end $$;

-- Teste de isolamento entre empresas e de papéis (RLS).
-- Como rodar: execute no projeto Supabase de DESENVOLVIMENTO. Tudo acontece numa transação que é
-- desfeita no final (o "erro" RESULTADO DOS TESTES é proposital e contém o relatório).
-- Critério: cada linha termina com [esperado ...]; qualquer divergência reprova a migração.

do $$
declare
  uA uuid := gen_random_uuid(); uB uuid := gen_random_uuid(); uC uuid := gen_random_uuid();
  orgA uuid; orgB uuid; empA uuid; empC uuid; schedA uuid; unitA uuid; tok uuid;
  out text := ''; n int; ok boolean;
begin
  insert into auth.users (id, aud, role, email) values
    (uA, 'authenticated', 'authenticated', 'a@teste.com'),
    (uB, 'authenticated', 'authenticated', 'b@teste.com'),
    (uC, 'authenticated', 'authenticated', 'c@teste.com');

  -- ===== Usuário A: cria a empresa A, funcionários, salário, escala =====
  perform set_config('request.jwt.claims', json_build_object('sub', uA, 'role', 'authenticated', 'email', 'a@teste.com')::text, true);
  execute 'set local role authenticated';
  orgA := public.create_organization('Loja A', 'comercio');
  select id into unitA from public.units where organization_id = orgA limit 1;
  insert into public.employees (organization_id, unit_id, name, sex) values (orgA, unitA, 'Maria', 'F') returning id into empA;
  insert into public.employees (organization_id, unit_id, name, user_id) values (orgA, unitA, 'Carlos (portal)', uC) returning id into empC;
  insert into public.employee_compensation (employee_id, organization_id, monthly_salary) values (empA, orgA, 2500);
  insert into public.schedules (organization_id, unit_id, start_date) values (orgA, unitA, date '2026-12-14') returning id into schedA;
  insert into public.assignments (organization_id, schedule_id, employee_id, work_date) values
    (orgA, schedA, empA, date '2026-12-14'), (orgA, schedA, empC, date '2026-12-14');
  select count(*) into n from public.organizations; out := out || 'A vê ' || n || ' empresa(s) [esperado 1]' || E'\n';
  select count(*) into n from public.audit_log; out := out || 'A vê ' || n || ' linha(s) de auditoria [esperado >= 4]' || E'\n';

  -- ===== Usuário B: empresa B separada =====
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', uB, 'role', 'authenticated', 'email', 'b@teste.com')::text, true);
  execute 'set local role authenticated';
  orgB := public.create_organization('Loja B', 'servicos');
  select count(*) into n from public.organizations; out := out || 'B vê ' || n || ' empresa(s) [esperado 1]' || E'\n';
  select count(*) into n from public.employees; out := out || 'B vê ' || n || ' funcionário(s) da A [esperado 0]' || E'\n';
  select count(*) into n from public.employee_compensation; out := out || 'B vê ' || n || ' salário(s) da A [esperado 0]' || E'\n';
  select count(*) into n from public.schedules where organization_id = orgA; out := out || 'B vê ' || n || ' escala(s) da A [esperado 0]' || E'\n';
  select count(*) into n from public.assignments; out := out || 'B vê ' || n || ' alocação(ões) da A [esperado 0]' || E'\n';
  update public.employees set name = 'HACK' where organization_id = orgA; get diagnostics n = row_count;
  out := out || 'B alterou ' || n || ' funcionário(s) da A [esperado 0]' || E'\n';
  begin
    insert into public.employees (organization_id, name) values (orgA, 'intruso'); ok := true;
  exception when others then ok := false; end;
  out := out || 'B inseriu funcionário na A: ' || ok || ' [esperado false]' || E'\n';
  begin
    insert into public.memberships (organization_id, user_id, role) values (orgA, uB, 'admin'); ok := true;
  exception when others then ok := false; end;
  out := out || 'B se auto-promoveu admin na A: ' || ok || ' [esperado false]' || E'\n';
  select count(*) into n from public.audit_log where organization_id = orgA; out := out || 'B vê ' || n || ' auditoria da A [esperado 0]' || E'\n';

  -- ===== A convida B como gerente; B aceita =====
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', uA, 'role', 'authenticated', 'email', 'a@teste.com')::text, true);
  execute 'set local role authenticated';
  insert into public.invitations (organization_id, email, role, invited_by) values (orgA, 'b@teste.com', 'manager', uA) returning token into tok;

  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', uB, 'role', 'authenticated', 'email', 'b@teste.com')::text, true);
  execute 'set local role authenticated';
  perform public.accept_invitation(tok);
  select count(*) into n from public.organizations; out := out || 'B (gerente da A) vê ' || n || ' empresa(s) [esperado 2]' || E'\n';
  select count(*) into n from public.employees where organization_id = orgA; out := out || 'Gerente vê ' || n || ' funcionário(s) da A [esperado 2]' || E'\n';
  select count(*) into n from public.employee_compensation; out := out || 'Gerente vê ' || n || ' salário(s) [esperado 0]' || E'\n';
  select count(*) into n from public.audit_log where organization_id = orgA; out := out || 'Gerente vê ' || n || ' auditoria da A [esperado 0]' || E'\n';
  begin
    insert into public.invitations (organization_id, email, role, invited_by) values (orgA, 'x@teste.com', 'admin', uB); ok := true;
  exception when others then ok := false; end;
  out := out || 'Gerente criou convite: ' || ok || ' [esperado false]' || E'\n';
  insert into public.assignments (organization_id, schedule_id, employee_id, work_date) values (orgA, schedA, empA, date '2026-12-15');
  out := out || 'Gerente editou escala em rascunho: ok [esperado ok]' || E'\n';
  update public.rule_sets set params = '{"hack":true}' where organization_id = orgA; get diagnostics n = row_count;
  out := out || 'Gerente alterou ' || n || ' conjunto(s) de regras da A [esperado 0]' || E'\n';
  begin
    perform public.accept_invitation(tok); ok := true;
  exception when others then ok := false; end;
  out := out || 'Convite usado 2 vezes: ' || ok || ' [esperado false]' || E'\n';

  -- ===== Último dono não pode sair =====
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', uA, 'role', 'authenticated', 'email', 'a@teste.com')::text, true);
  execute 'set local role authenticated';
  begin
    delete from public.memberships where organization_id = orgA and user_id = uA; ok := true;
  exception when others then ok := false; end;
  out := out || 'Último dono saiu da empresa: ' || ok || ' [esperado false]' || E'\n';

  -- publica a escala; depois dela, ninguém edita
  update public.schedules set status = 'published', published_at = now(), published_by = uA where id = schedA;
  update public.assignments set shift_id = null where schedule_id = schedA; get diagnostics n = row_count;
  out := out || 'Editou ' || n || ' alocação(ões) de escala já publicada [esperado 0]' || E'\n';

  -- ===== Funcionário C (portal) =====
  execute 'reset role';
  insert into public.memberships (organization_id, user_id, role) values (orgA, uC, 'employee');
  perform set_config('request.jwt.claims', json_build_object('sub', uC, 'role', 'authenticated', 'email', 'c@teste.com')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.employees; out := out || 'Funcionário vê ' || n || ' cadastro(s) [esperado 1: o próprio]' || E'\n';
  select count(*) into n from public.assignments; out := out || 'Funcionário vê ' || n || ' alocação(ões) [esperado 1: a própria, publicada]' || E'\n';
  select count(*) into n from public.employee_compensation; out := out || 'Funcionário vê ' || n || ' salário(s) [esperado 0]' || E'\n';
  select count(*) into n from public.schedules; out := out || 'Funcionário vê ' || n || ' escala(s) publicada(s) [esperado 1]' || E'\n';
  update public.employees set name = 'Alterado' where id = empC; get diagnostics n = row_count;
  out := out || 'Funcionário alterou ' || n || ' cadastro(s) [esperado 0]' || E'\n';
  begin
    insert into public.assignments (organization_id, schedule_id, employee_id, work_date) values (orgA, schedA, empC, date '2026-12-20'); ok := true;
  exception when others then ok := false; end;
  out := out || 'Funcionário inseriu alocação: ' || ok || ' [esperado false]' || E'\n';

  -- ===== Anônimo =====
  execute 'reset role';
  execute 'set local role anon';
  begin
    select count(*) into n from public.organizations; out := out || 'Anônimo leu organizations: ' || n || ' linhas [esperado erro ou 0]' || E'\n';
  exception when others then out := out || 'Anônimo bloqueado em organizations [esperado]' || E'\n'; end;
  begin
    select count(*) into n from public.employees; out := out || 'Anônimo leu employees: ' || n || ' linhas [esperado erro ou 0]' || E'\n';
  exception when others then out := out || 'Anônimo bloqueado em employees [esperado]' || E'\n'; end;

  execute 'reset role';
  raise exception E'RESULTADO DOS TESTES (transação desfeita):\n%', out;
end $$;

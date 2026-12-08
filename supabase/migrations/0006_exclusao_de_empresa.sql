-- Migração 0006: permitir excluir uma empresa.
-- Problema: ao apagar a empresa, os gatilhos de auditoria gravavam linhas que apontavam para a própria
-- empresa que estava sendo apagada, e a chave estrangeira bloqueava tudo.
-- Correção: a trilha de auditoria não tem chave estrangeira para a empresa (continua indexada).
-- Assim a auditoria sobrevive à exclusão, o que também serve de prova do que foi apagado.
-- Aplicada no projeto escala-inteligente em 08/12/2026.

alter table public.audit_log drop constraint if exists audit_log_organization_id_fkey;

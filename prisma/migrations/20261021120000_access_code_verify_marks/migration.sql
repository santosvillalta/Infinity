-- SEC-01 (revisão 7d191cc) — marca TRANSITÓRIA da validação de código de orçamento. ADITIVA; nada existente muda.
-- Cada validação INSERE e APAGA uma linha aqui, na mesma transação. Não guarda nada (sem e-mail, código, IP, orçamento).
-- Para quê: todo caminho de validação (certo, errado, inexistente, expirado…) passa a gravar no WAL e a esperar o flush no
-- commit — o tempo de resposta fica uniforme SEM reduzir a durabilidade (substitui `SET LOCAL synchronous_commit TO OFF`,
-- que deixava consumo e tentativas se perderem numa queda do banco). A tabela fica sempre vazia (tuplas mortas → autovacuum).
-- Rollback: scripts/dev/rollback-sec01.sql (DROP TABLE), só depois que nenhuma imagem que a usa estiver atendendo.
CREATE TABLE "access_code_verify_marks" (
  "id" BIGSERIAL PRIMARY KEY,
  "at" TIMESTAMPTZ NOT NULL DEFAULT now()
);

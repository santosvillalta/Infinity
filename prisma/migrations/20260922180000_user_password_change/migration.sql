-- Correção final da Etapa 23B: troca obrigatória de senha provisória e invalidação de sessões.
-- must_change_password: usuário criado/redefinido pelo painel com senha provisória; sem permissões até trocar.
-- password_changed_at: sessões emitidas ANTES deste instante deixam de valer (troca ou redefinição de senha).
-- Aditiva: usuários existentes ficam como estão (false / NULL).
ALTER TABLE "users"
  ADD COLUMN "must_change_password" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "password_changed_at" TIMESTAMPTZ;

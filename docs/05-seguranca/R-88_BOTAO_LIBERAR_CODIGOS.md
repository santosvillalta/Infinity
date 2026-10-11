# R-88 — botão "Liberar códigos deste e-mail" no painel

> [Índice da documentação](../README.md) › **Segurança**

> Condição do dono ao aceitar o R-88 (10/10/2026): "sim, com o botão no painel" (ver
> [`R-88_TETO_TENTATIVAS_CODIGO.md`](R-88_TETO_TENTATIVAS_CODIGO.md)). Branch `claude/r88-unlock-button`, base `main` `bee0e2e`
> (R-88 e R-99 já incorporados).

## O que faz
- Tela **Atendimento → Liberar códigos de um e-mail** (`/admin/atendimento/codigos`). O atendente digita o e-mail, escolhe
  a finalidade (todas ou uma), marca "o próprio cliente pediu e conferi a identidade" e confirma.
- Executa o MESMO desbloqueio do `pnpm ops:unlock-codes` (`clearAccessCodeFailures`): apaga as tentativas erradas e os
  códigos já emitidos do e-mail. Nenhuma regra nova de desbloqueio; o painel só chama o serviço existente.
- Mensagem depois: o que foi liberado (finalidade, tentativas e códigos apagados), se ainda há códigos de outras finalidades
  contando no limite diário de envio e, quando inclui a confirmação de cadastro, que **o cadastro em andamento foi
  encerrado** (o cliente refaz o cadastro ou usa "Esqueci minha senha").

## Quem pode
- Permissão **`customers.write`** (papéis Administrador e Atendimento). Financeiro e Estoque não veem o link e o serviço
  recusa. Nunca público: rota do painel (middleware) + permissão revalidada no serviço.
- O operador vem da **sessão do painel** (nome de quem está logado), não de um campo digitado. A auditoria
  `customer.access_codes_unlocked` passa a registrar `actorType: "user"` e o id do usuário do painel; o script de operação
  continua como `system` com o nome informado. Nunca o e-mail do cliente na auditoria.

## Cenários de falha
- **Clique duplo / repetição:** o desbloqueio é idempotente (a 2ª vez apaga zero linhas); o botão fica desativado enquanto
  envia. Cada execução é auditada.
- **Resposta perdida:** repetir é seguro (mesmo motivo).
- **Concorrência com o cliente pedindo código:** o serviço usa a mesma trava por endereço da emissão (sem estado misto).
- **Acesso de outra pessoa:** sem `customers.write`, recusado e nada apagado. Sem a confirmação de identidade marcada,
  recusado e nada apagado.
- **E-mail digitado errado:** nada a desfazer de perigoso — apagar tentativas/códigos de um e-mail só devolve ao estado
  "sem tentativas"; nenhum acesso é concedido (o cliente ainda precisa receber e digitar um código novo).
- **Dado pessoal:** o e-mail vai no corpo do formulário (POST), nunca na URL nem na auditoria.

## Impacto
- Código: um serviço novo de painel (`src/modules/customers/access-codes-admin.service.ts`), um parâmetro opcional
  (`actorId`) no `clearAccessCodeFailures`, uma tela e um item no catálogo de ações (`config/admin-actions.ts`).
- Sem migration, sem configuração, sem mudança nas telas do cliente.

## Rollback
Fechar o PR, ou `git revert` do commit. O desbloqueio continua disponível pelo `pnpm ops:unlock-codes`.

## Testes (antes da implementação)
`tests/db/r88-unlock-panel.test.ts`: permissão (estoque e financeiro recusados, nada apagado), confirmação obrigatória,
auditoria com o usuário do painel e sem o e-mail, efeito (código volta a valer; desbloquear a confirmação de cadastro
encerra o cadastro em andamento) e a mensagem.

# Evidência — PR 1 "Tire sua dúvida sobre este produto"

Desenho: `docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md` §3.1. Banco descartável `_test` em contêiner próprio.

| Arquivo | O quê |
|---|---|
| `before.log` | `tests/db/support-product.test.ts` ANTES do código: 10 de 11 falham pelo motivo certo (`productSlug` desconhecido). O 11º (CHECK do banco) passava sem valor, porque a coluna ainda não existia; depois da migration ele passa conferindo o nome do CHECK. |
| `before-safe-back.log` / `after-safe-back.log` | volta do login para a dúvida: falha antes, passa depois |
| `after.log` | suítes afetadas (atendimento da Etapa 26/26A, rota `/api/suporte`, aviso ao dono, modelos e e-mails): 34 arquivos, 279 testes |
| `after-final.log` | depois do ajuste de posição do botão e da autorrevisão: 58 arquivos, 493 testes (componentes da loja, página do produto, `src/lib`) |
| `rollback.log` | ensaio do `docs/rollback/20261030090000_support_product_link.down.sql` com 2 dúvidas de produto + 1 conversa comum criadas pelo serviço real: dúvidas viram `account`, mensagens intactas, coluna e CHECK saem; depois `prisma migrate deploy` reaplica |

Typecheck (`tsc --noEmit`) e lint dos arquivos alterados: limpos. E2E novo (`tests/e2e/produto-duvida.spec.ts`) e o ajuste de `orcamento-solicitar.spec.ts` rodam no CI.
Caminho completo provado à mão na prévia local (dados fictícios): visitante → "Tire sua dúvida" → entrar → volta para a dúvida → envio → conversa `origin = product` + aviso à loja enviado.

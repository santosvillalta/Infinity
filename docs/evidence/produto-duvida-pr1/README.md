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

## Ajuste visual (pedido do dono, 25/10 — v2)
Botão "Tire sua dúvida sobre este produto" com o contorno no degradê da Infinity (`.st-btn-brand`, tokens `--st-rgb`/`--st-b` já existentes) e ícone azul da marca; texto na cor do texto (≈ 17:1 no claro, ≈ 15:1 no escuro). O texto passa a quebrar linha: com `nowrap`, no celular o quadro de ajuda saía 9 px da tela (medido: `scrollWidth` 384 em 375 px; depois 320/375/390 px sem transbordar).

## Revisão independente do #141 (APROVÁVEL COM RESSALVAS) — correções
| Achado | O que mudou | Prova |
|---|---|---|
| MÉDIA — aviso ao dono sem limite | chave do aviso por HORA (`owner.product_doubt:<AAAA-MM-DDTHH>`), única na fila | `before-r141.log` (3 testes novos falham) → `after-r141.log` (73 arquivos, 652 testes) |
| BAIXA — /entrar sem cartão nem WhatsApp | cartão do produto + "Fale pelo WhatsApp" (só se configurado) | capturas v3 |
| BAIXA — produto sem oferta | botão também no retorno antecipado do painel de compra | revisão de código + capturas |
| BAIXA (UX) — 3 botões parecidos | compra indisponível: só "Pedir orçamento" no quadro; a dúvida logo abaixo | capturas v3; `produto.spec.ts` ajustado |
| BAIXA (teste) — `orcamento-solicitar.spec.ts` dependia de `canBuy` | o link do orçamento é aceito nos dois estados | CI |
| BAIXA (opcional) — avisos pendentes no rollback | `.down.sql` encerra `owner_product_doubt` não enviado como `failed/entity_missing` | `rollback.log` (2ª rodada, com aviso pendente) |

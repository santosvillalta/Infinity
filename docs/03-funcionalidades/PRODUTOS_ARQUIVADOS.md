# Produtos arquivados (R-227)

> [Índice da documentação](../README.md) › **Funcionalidades**

Pedido do dono (27/12): arquivados fora da página de produtos e uma opção de excluir. Duas entregas separadas.

## 1. Entrega A — aba "Arquivados" (sem migration)

| Onde | Como ficou |
|---|---|
| `/admin/produtos` | Só publicados, rascunhos e fora do ar. O campo "Situação" não oferece "Arquivado" |
| Aba "Arquivados (N)" | É o endereço `?status=archived` (os links `?status=` antigos seguem valendo). N = todos os arquivados, sem contar a busca. Busca e "precisam de revisão" acompanham a troca de aba |
| Busca na lista principal que não acha nada ali | Mostra "1 resultado em Arquivados" (ou "N resultados"), com link |
| "Voltar para a lista" | O produto volta como **rascunho**, nunca publicado; fica auditado (`product.status.changed`, de `archived` para `draft`). Só age se o produto ainda estiver arquivado: clique repetido ou tela antiga não tira do ar o que alguém publicou depois |
| Permissão | `products.write`, conferida no servidor |
| Última página ficou vazia | Vai para a última página que existe |

Ações rápidas "Preço", "Estoque" e "Destacar" não aparecem na aba (o nome abre o produto). Não há seleção em massa nesta tela.
A página do produto arquivado continua com "Publicar na loja", como antes.

**Volta:** reverter o código. Não há mudança no banco; produto que voltou para rascunho pode ser arquivado de novo.

Provas: `tests/db/r227-arquivados.test.ts` e `tests/e2e/produtos-arquivados.spec.ts` (390 e 1366 px).

## 2. Onde arquivados ainda aparecem (só relatado, nada mudado)

| Tela | O que acontece hoje |
|---|---|
| Estoque | Lista os arquivados junto com os outros |
| Custos | Lista os arquivados junto com os outros |
| Importar vendas do ML: escolha do produto | Oferece arquivados (venda antiga pode ser de produto arquivado) |
| Promoções (nova e editar): escolha de produtos | Oferece arquivados, ordenados por situação |
| Kit: escolha da peça | Oferece peça arquivada |
| Planilha de produtos (baixar) | Inclui arquivados |
| Cupons | Não escolhem produto |

## 3. Entrega B — excluir produto

**Não programada.** Só a análise de impacto e volta, fora do repositório (`coordenacao/analises/R-227-excluir-produto.md`), à espera do aceite da coordenação.
Não existe botão "Excluir".

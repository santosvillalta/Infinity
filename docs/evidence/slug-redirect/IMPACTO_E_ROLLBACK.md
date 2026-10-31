# RG-9 / R-184 — endereços antigos (slug) redirecionam para o atual — impacto e rollback (Arquiteto 15, 31/10/2026)

Origem: Revisor Geral de dinheiro e estoque (RG-9). Trocar o slug de produto/categoria publicados quebrava todo link antigo (404, sem histórico).

## O que muda
- **Tabela nova `slug_redirects`** (migration ADITIVA `20261031120000_slug_redirects`): endereço antigo + produto OU categoria (CHECK de exatamente um alvo;
  endereço antigo único por tipo; linha some junto com o produto/categoria — CASCADE). Nada existente muda; sem backfill.
- **Ao trocar o slug** (painel e planilha usam `updateProductTx`; categoria em `updateCategory`): o antigo é guardado na MESMA transação.
  Voltar a um endereço antigo, ou outro item assumir um endereço que era antigo, apaga essa linha (o endereço passa a ser "atual").
- **Páginas `/p/<slug>` e `/c/<slug>`**: se o endereço não achou a entidade, consulta `slug_redirects`; achando entidade NA LOJA, redireciona
  (`permanentRedirect`: HTTP 308, tratado pelo Google como 301) direto ao endereço atual, mantendo a query (página/filtros); senão, 404 como hoje.
  Maiúsculas (`/p/SLUG`) viram minúsculas. Nunca há corrente de redirecionamentos: a linha guarda a entidade, não o "próximo" endereço.

## Lado seguro e vazamento
- Rascunho, arquivado ou excluído: o redirecionamento NÃO responde (404) — não revela nada que o endereço atual não revele.
- O endereço atual nunca passa pela tabela (a página só consulta quando não achou). Nenhum dado de preço, estoque, pedido ou cliente é tocado.
- Resíduo aceito: slugs trocados ANTES deste PR não têm histórico (já se perderam). Endereço antigo reaproveitado por outro item vai para esse item.

## Cenários cobertos (`tests/db/arq15-slug-redirect.test.ts`, 11)
troca simples; trocas em sequência (todos os antigos → o atual, sem corrente); voltar a um endereço antigo; outro produto não herda; produto fora da loja
(rascunho/excluído) → null; maiúsculas; endereço assumido por outro item; categoria (inclui inativa); listas de produto e categoria separadas; CHECKs do banco
(sem alvo, dois alvos, antigo duplicado). `slug-redirect-pages.test.ts` confere que as duas páginas redirecionam antes do 404.

## Banco
Revisão independente da migration é obrigatória (CLAUDE.md). `prisma migrate diff` não aponta divergência da nova tabela. Rollback: `docs/rollback/20261031120000_slug_redirects.down.sql`
(só `DROP TABLE`; volte o CÓDIGO antes), ensaiado em banco descartável: `docs/evidence/slug-redirect/rollback.log` (o banco do ensaio estava vazio
depois dos testes; a tabela some e a migration reaplica sem erro). Depois do rollback os links antigos voltam a dar "não encontrada", como antes.

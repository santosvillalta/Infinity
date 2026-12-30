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

## 3. Entrega B — excluir produto (aprovada pelo dono em 27/12: opção C)

"Excluir" vai marcar `products.deleted_at` (o registro e as fotos ficam; o código não é reusado). Dois PRs: **B1, a trava** (este §), e B2, permissão,
botão e auditoria (§3.3). A trava do B1, sozinha, não mudava nada visível.

### 3.1 B1, a trava: impacto e volta (escrito antes do código)

**O que muda.** A escrita ligada a um produto recusa o que tiver `deleted_at` preenchido, e confere **na hora de gravar**, dentro da própria
transação (`src/modules/products/live-product.ts`). Conferir antes da transação não basta: uma aba velha que já passou pela conferência gravaria
depois da exclusão. Há três jeitos, conforme quem escreve:

| Quem escreve | Como confere | O que passa a esperar |
|---|---|---|
| Painel e planilha que mudam o produto | `FOR NO KEY UPDATE` na linha do produto, em ordem de identificador | outra escrita do mesmo produto e quem estiver com a linha presa (compra em andamento) |
| Quem grava algo novo ligado ao produto (item de carrinho, pergunta, avaliação, orçamento, atendimento, anúncio) | `FOR KEY SHARE` **imediatamente antes de gravar**: é a trava que o banco já toma ao inserir a linha filha | só quem usa `FOR UPDATE` (compra, estoque, exclusão) |
| Item que já está no carrinho (mudar quantidade) | condição `deleted_at IS NULL` na própria gravação, sem trava | nada de novo |

**Regra da tela que o cliente aciona:** a linha do produto não fica presa durante conferências e leituras. Trava compartilhada que chega antes da
hora passa na frente da compra, que pede a linha inteira e fica esperando. O painel pode travar no começo. A compra e a conversão de orçamento já
travavam a linha; agora conferem `deleted_at` **no próprio comando da trava** (os dados lidos antes dela podem estar velhos).

Ordem das travas: orçamento ou importação → produtos → carrinho; no carrinho, o item novo é gravado com o carrinho já travado e o produto travado só
ali, a mesma ordem que o banco já seguia ao inserir o item. Sem migration, sem permissão nova, sem tela nova.

**Impacto.** Com nenhum produto excluído (é o caso hoje, porque não há como excluir), as respostas são as mesmas. O que muda são as esperas da tabela
acima; o anúncio do ML e o pedido de orçamento passaram a gravar dentro de uma transação. A compra foi comparada com a `main` sob carrinhos
concorrentes antes da entrega; o que não foi medido (painel e planilha junto com venda real, volume de produção) fica para observar depois de
instalar. Leitura de loja, pedido pago, lucro e relatório não muda.

**Volta.** Reverter o PR. Não há mudança no banco. Se o B2 já estiver instalado, a volta é do B2 primeiro.

### 3.2 Pontos que escrevem por produto, um a um

Teste: `tests/db/r227-trava-excluido.test.ts`, um caso por número. Os casos de recusa seguram a linha do produto como a exclusão vai segurar,
disparam a escrita e marcam `deleted_at` antes de soltar: a escrita tem de ser recusada e nada pode mudar. Os casos 37 a 40 cobrem a linha livre
durante a conferência do carrinho, a compra e a conversão de orçamento que esperavam a exclusão, e o item que sobrar num carrinho. Evidências em
`docs/evidence/excluir-produto-b1/`. Para quem é cliente, a recusa usa as mensagens de sempre ("não está mais disponível"), sem falar em exclusão.
Ligação nova com produto no schema sem decisão falha em `config/__tests__/product-references.test.ts`.

| Nº | Ponto | Antes | Na trava |
|---|---|---|---|
| 1 | Editar dados do produto (`updateProduct`, também pela planilha) | conferia fora da transação | recusa |
| 2 | Publicar, tirar do ar, arquivar (`setProductStatus`) | **não conferia: publicava um excluído** | recusa |
| 3 | "Voltar para a lista" (`restoreArchivedProduct`) | já recusava no próprio `UPDATE` | igual |
| 4 | Criar opção de venda (`addOffer`) | não conferia | recusa |
| 5 | Editar opção (`updateOffer`) | não conferia | recusa |
| 6 | Ordem das opções (`moveOffer`) | não conferia | recusa |
| 7 | Peso e medidas do pacote (`setOfferPackage`) | não conferia | recusa |
| 8 | Ligar código/apelido (`addAlias`) | não conferia | recusa |
| 9 | Desligar código/apelido (`removeAlias`) | não conferia | recusa |
| 10 | Composição do kit (`setBundleItems`) | conferia só as peças | recusa o kit e a peça |
| 11–14 | Foto: enviar, remover, principal, ordem | não conferia | recusa |
| 15 | Vídeo: enviar, remover, legenda, ordem | já travava e conferia | igual |
| 16 | Criar produto com o código de um excluído | recusava como "já existe" | diz que o código é de um excluído |
| 17 | Custo (`setProductCost`, também planilha) | conferia fora da transação | recusa |
| 18 | Preço (`setChannelPrice`, também planilha) | não conferia | recusa |
| 19 | Faixas de preço (`setPriceTiers`) | não conferia | recusa |
| 20 | Estoque: entrada e saída (`recordMovement`) | conferia fora da transação | recusa |
| 21 | Estoque: contagem (`recordInventoryCount`) | **não conferia** | recusa |
| 22 | Estoque: estorno de movimento (`reverseMovement`) | **não conferia** | recusa |
| 23 | Promoção: criar, editar, salvar rascunho | não conferia | recusa o produto na lista |
| 24 | Sinônimo de busca apontando para o produto | conferia fora da transação | recusa |
| 25 | Orçamento: item novo | **não conferia** | recusa |
| 26 | Orçamento: mudar item existente | não conferia | recusa |
| 27 | Orçamento pedido pelo cliente | conferia fora da transação | recusa |
| 28 | Pergunta pública nova | conferia fora da transação | recusa |
| 28b | Responder pergunta "em particular" (abre atendimento novo ligado ao produto) | não conferia | recusa |
| 29 | Avaliação nova (conta e convite) | conferia fora da transação | recusa |
| 30 | Dúvida sobre produto (atendimento novo) | conferia fora da transação | recusa |
| 31 | Carrinho: pôr item novo | conferia fora da transação | recusa |
| 37 | Carrinho: mudar quantidade de item que já está | conferia fora da transação | a gravação não muda item de excluído; se a exclusão ainda não terminou, grava e o item fica indisponível |
| 32 | Carrinho: juntar o de visitante ao entrar | copiava | não copia o item excluído |
| 33 | Vendas do ML: ligar código a um produto | conferia fora da transação | recusa |
| 34 | Vendas do ML: aplicar a importação | relia sem travar | trava as peças antes de gravar; se uma foi excluída, pede para conferir a prévia de novo |
| 34b | Vendas do ML: código igual ao de um excluído, sem ligação guardada | "nenhum alias" | avisa que era de um produto excluído |
| 35 | Planilha de produtos: desfazer | mexia no excluído | pula o item, com aviso, e desfaz o resto |
| 35b | Planilha de produtos: aplicar prévia feita antes da exclusão (e prévia nova com o código) | já recusava | igual |
| 36 | Anúncios do ML: ligar anúncio novo por código, simples ou com variações (36b: a leitura antiga) | ligava | não liga |
| 39 | Carrinho enviado por link (R-232): criar o link | não existia | recusa; o link já criado mostra o item como indisponível |

**Venda do ML de produto excluído.** O arquivo não é recusado: a venda com esse código aparece como "falta ligar", com o aviso de que o código era
de um produto excluído, e pode ser ligada a outro produto. As demais vendas entram.

**Sem trava, de propósito:**

| Escrita | Por quê |
|---|---|
| Pedido (checkout e orçamento convertido) | Já trava as linhas dos produtos; a conferência de excluído vai no mesmo comando (casos 38 e 39) |
| Baixa, cancelamento, devolução e realocação de estoque de um pedido | Só existem para produto com pedido, e produto com pedido não pode ser excluído; travar aqui arriscaria segurar dinheiro |
| Responder ou moderar pergunta, avaliação ou atendimento que já existe; rotinas de privacidade | O registro impede a exclusão (análise §1, no B2) |
| Avisos do Centro de Atenção e estatística de visita | Dados derivados; o B2 fecha os avisos abertos |
| Desativar sinônimo de busca; remover item de orçamento; desfazer importação de vendas | Só desligam ou apagam a ligação |

**Para o B2** (não feito aqui):
- a exclusão trava a mesma linha com `FOR UPDATE` e confere os bloqueios **depois** da trava; é ela que fecha a corrida com tudo o que está acima;
- a exclusão apaga os itens de carrinho do produto. Um carrinho ainda pode receber ou manter o item logo depois: ele aparece como indisponível, não
  muda de quantidade e não vira pedido (caso 40);
- dar tempo máximo e mensagem clara à espera da trava; dentro da transação da exclusão, só o cliente da transação;
- precisa tirar o produto das promoções: uma promoção que ficasse com um excluído na lista passaria a recusar a gravação;
- o endereço (`slug`) e o código de barras também ficam presos no excluído, como o código: criar produto novo com o mesmo nome diria "Slug já existe";
- o aviso das vendas do ML depende do código de venda ser igual ao SKU, porque as ligações antigas são apagadas.

### 3.3 B2, o botão Excluir: impacto e volta (escrito antes do código)

**O que muda.** Na aba "Arquivados", quem tem a permissão nova `products.delete` (só o Administrador) ganha o botão "Excluir". Excluir preenche
`products.deleted_at`: o produto some da loja e do painel. O registro, as fotos, os vídeos, o histórico de preço, os custos e os movimentos de estoque
ficam. O código (SKU), o endereço e o código de barras continuam presos no excluído. Pelo painel não dá para desfazer.

**Migration só de dados** (`20261230120000_products_delete_permission`): cria a permissão e a liga ao Administrador. Nenhuma tabela ou coluna muda.

**Quando a exclusão é recusada** (o primeiro motivo encontrado aparece na tela; a mesma função atende a tela e o servidor, que confere de novo com
a linha do produto travada):

| Motivo | Onde |
|---|---|
| Não está arquivado, ou já foi excluído | `products` |
| Foi vendido num pedido ou em venda importada do Mercado Livre | `order_items`, `channel_order_items` |
| Está num orçamento | `quote_items` |
| Tem avaliação, pergunta ou atendimento | `product_reviews`, `product_review_invite_uses`, `product_questions`, `support_cases` |
| Já teve reserva de estoque | `stock_reservations` |
| Está no carrinho de um cliente (carrinho ainda no prazo) | `cart_items` |
| Está num carrinho enviado por link que ainda vale (não desligado e no prazo) | `shared_cart_items` |
| É peça de um kit | `bundle_items` |
| Está ligado a um anúncio do Mercado Livre | `marketplace_listings`, `marketplace_listing_variants` |
| Tem estoque físico maior que zero (movimentos do próprio produto) | `inventory_movements` |

O carrinho enviado por link nasceu depois da análise aceita (R-232). Fica do lado seguro: recusa enquanto o link vale.

**Numa transação só**, nesta ordem: trava a linha do produto (`FOR UPDATE`, espera no máximo 5 s, com mensagem clara se não vier); confere os
bloqueios; grava na auditoria (`product.deleted`) a cópia completa das linhas que descrevem o produto; apaga códigos/apelidos, sinônimos de busca,
itens de carrinho vencido, a participação em promoções e a composição, quando o produto é o kit; tira o id das sugestões de apelido; fecha os avisos
abertos do Centro de Atenção; marca `deleted_at` (com a condição "arquivado e não excluído" no próprio comando). Os avisos calculados deixam de citar
produto excluído.

**Impacto.** Sem ninguém clicar em "Excluir", nada muda. Loja, busca, sitemap e feed já não mostram arquivado. Pedido, pagamento, estoque de pedido,
lucro e relatório de venda não mudam (produto com venda não pode ser excluído). Uma promoção que só tinha o produto excluído deixa de valer para
qualquer produto. Relatórios de visita que ignoram excluídos deixam de contar as visitas dele.

**Volta do código.** Na ordem do próprio arquivo `docs/rollback/20261230120000_products_delete_permission.down.sql`: primeiro o banco,
depois a versão antiga. Cópia do banco; parar loja, worker e backup; rodar o arquivo (apaga só a permissão); só então
`infinity-atualizar <commit antigo>`, que recusa a versão antiga enquanto a migration constar no banco. Os produtos já excluídos continuam excluídos, e a trava do
B1 continua valendo para eles.

**Desfazer a exclusão de um produto (suporte, sem botão):** passo a passo no §3.4, ensaiado em banco de teste por `tests/db/r227-excluir.test.ts`.

### 3.4 Suporte: desfazer a exclusão de um produto

Não há botão. É feito no banco, com cópia do banco antes. Trocar `O-CODIGO-DO-PRODUTO` pelo código (SKU) e rodar o bloco inteiro. O produto volta
para **Arquivados** (nunca publicado, nem em destaque). Não voltam: itens de carrinho vencido, sugestões de apelido e o estado dos avisos. Código que
nesse meio-tempo foi ligado a outro produto continua no outro; promoção apagada ou peça excluída depois ficam de fora.

```sql
BEGIN;
UPDATE products SET deleted_at = NULL WHERE sku = 'O-CODIGO-DO-PRODUTO' AND deleted_at IS NOT NULL;

INSERT INTO product_aliases
SELECT r.* FROM (SELECT before FROM audit_logs WHERE action = 'product.deleted'
        AND entity_id = (SELECT id::text FROM products WHERE sku = 'O-CODIGO-DO-PRODUTO') ORDER BY created_at DESC LIMIT 1) a,
     jsonb_populate_recordset(NULL::product_aliases, a.before -> 'product_aliases') r
ON CONFLICT DO NOTHING;

INSERT INTO search_aliases
SELECT r.* FROM (SELECT before FROM audit_logs WHERE action = 'product.deleted'
        AND entity_id = (SELECT id::text FROM products WHERE sku = 'O-CODIGO-DO-PRODUTO') ORDER BY created_at DESC LIMIT 1) a,
     jsonb_populate_recordset(NULL::search_aliases, a.before -> 'search_aliases') r
ON CONFLICT DO NOTHING;

INSERT INTO promotion_items
SELECT r.* FROM (SELECT before FROM audit_logs WHERE action = 'product.deleted'
        AND entity_id = (SELECT id::text FROM products WHERE sku = 'O-CODIGO-DO-PRODUTO') ORDER BY created_at DESC LIMIT 1) a,
     jsonb_populate_recordset(NULL::promotion_items, a.before -> 'promotion_items') r
WHERE EXISTS (SELECT 1 FROM promotions p WHERE p.id = r.promotion_id)
ON CONFLICT DO NOTHING;

INSERT INTO bundle_items
SELECT r.* FROM (SELECT before FROM audit_logs WHERE action = 'product.deleted'
        AND entity_id = (SELECT id::text FROM products WHERE sku = 'O-CODIGO-DO-PRODUTO') ORDER BY created_at DESC LIMIT 1) a,
     jsonb_populate_recordset(NULL::bundle_items, a.before -> 'bundle_items') r
WHERE EXISTS (SELECT 1 FROM products c WHERE c.id = r.component_product_id AND c.deleted_at IS NULL)
ON CONFLICT DO NOTHING;

INSERT INTO audit_logs (id, actor_type, action, entity_type, entity_id)
SELECT gen_random_uuid(), 'system', 'product.delete_undone', 'product', id::text FROM products WHERE sku = 'O-CODIGO-DO-PRODUTO';
COMMIT;
```

Depois: abrir o painel em Produtos › Arquivados e conferir o produto.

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
botão e auditoria. **Até o B2 não existe botão nem caminho no sistema para excluir**: a trava não muda nada visível.

### 3.1 B1, a trava: impacto e volta (escrito antes do código)

**O que muda.** Toda escrita ligada a um produto passa a travar a linha dele **dentro da própria transação**, em ordem de identificador, e a recusar
se `deleted_at` estiver preenchido (`src/modules/products/live-product.ts`). Duas forças: **de referência** (`FOR KEY SHARE`, a que o banco já toma ao
gravar uma linha filha) para quem só grava algo ligado ao produto, que só espera quem usa `FOR UPDATE` (exclusão, compra, estoque); e **de escrita** (`FOR NO KEY UPDATE`) para quem muda a linha do produto. Ordem das
travas, igual à do checkout: orçamento ou importação → produtos → carrinho. Conferir antes da transação não basta:
uma aba velha que já passou pela conferência gravaria depois da exclusão. Sem migration, sem permissão nova, sem tela nova.

**Impacto.** Com nenhum produto excluído (é o caso hoje, porque não há como excluir), o sistema se comporta igual. Esperas novas, de frações de
segundo: editar produto, opção ou foto espera outra escrita do mesmo produto e a compra em andamento dele; pôr no carrinho espera a compra em
andamento. O carrinho (mudar quantidade), o anúncio do ML e o pedido de orçamento passaram a gravar dentro de uma transação. Leitura de loja, pedido, lucro e relatório não muda. Pagamento e ciclo do pedido
não ganham trava nova.

**Volta.** Reverter o PR. Não há mudança no banco. Se o B2 já estiver instalado, a volta é do B2 primeiro.

### 3.2 Pontos que escrevem por produto, um a um

Teste: `tests/db/r227-trava-excluido.test.ts`, um caso por número. Cada caso segura a linha do produto como a exclusão vai segurar, dispara a
escrita e marca `deleted_at` antes de soltar: a escrita tem de ser recusada e nada pode mudar. **Antes da correção:** falharam 37 dos 38 primeiros
casos (o 3 já era protegido) e, depois, o 28b; o 35b já passava. **Depois:** 40 de 40. Para quem é cliente, a recusa usa as mensagens de sempre
("não está mais disponível"), sem falar em exclusão.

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
| 31 | Carrinho: pôr e mudar quantidade | conferia fora da transação | recusa |
| 32 | Carrinho: juntar o de visitante ao entrar | copiava | não copia o item excluído |
| 33 | Vendas do ML: ligar código a um produto | conferia fora da transação | recusa |
| 34 | Vendas do ML: aplicar a importação | relia sem travar | trava as peças antes de gravar; se uma foi excluída, pede para conferir a prévia de novo |
| 34b | Vendas do ML: código igual ao de um excluído, sem ligação guardada | "nenhum alias" | avisa que era de um produto excluído |
| 35 | Planilha de produtos: desfazer | mexia no excluído | pula o item, com aviso, e desfaz o resto |
| 35b | Planilha de produtos: aplicar prévia feita antes da exclusão (e prévia nova com o código) | já recusava | igual |
| 36 | Anúncios do ML: ligar anúncio novo por código, simples ou com variações (36b: a leitura antiga) | ligava | não liga |

**Venda do ML de produto excluído.** O arquivo não é recusado: a venda com esse código aparece como "falta ligar", com o aviso de que o código era
de um produto excluído, e pode ser ligada a outro produto. As demais vendas entram.

**Sem trava, de propósito:**

| Escrita | Por quê |
|---|---|
| Pedido (checkout e orçamento convertido) | Já trava as linhas dos produtos e recusa o que não estiver publicado |
| Baixa, cancelamento, devolução e realocação de estoque de um pedido | Só existem para produto com pedido, e produto com pedido não pode ser excluído; travar aqui arriscaria segurar dinheiro |
| Responder ou moderar pergunta, avaliação ou atendimento que já existe; rotinas de privacidade | O registro impede a exclusão (análise §1, no B2) |
| Avisos do Centro de Atenção e estatística de visita | Dados derivados; o B2 fecha os avisos abertos |
| Desativar sinônimo de busca; remover item de orçamento; desfazer importação de vendas | Só desligam ou apagam a ligação |

**Para o B2** (não feito aqui):
- a exclusão trava a mesma linha com `FOR UPDATE` e confere os bloqueios **depois** da trava; é ela que fecha a corrida com tudo o que está acima;
- precisa tirar o produto das promoções: uma promoção que ficasse com um excluído na lista passaria a recusar a gravação;
- o endereço (`slug`) e o código de barras também ficam presos no excluído, como o código: criar produto novo com o mesmo nome diria "Slug já existe";
- o aviso das vendas do ML depende do código de venda ser igual ao SKU, porque as ligações antigas são apagadas.

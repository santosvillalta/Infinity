# Painel de impacto: levantamento das ações do painel (fase 1, 11/10/2026)

> [Índice da documentação](../../README.md) › **Histórico** › Coordenação

> **Registro histórico (sanitizado em 16/10/2026).** Todas as ações do painel (104), as sensíveis (80), as que já tinham painel (13) e os 5 textos errados A1–A5 que a fase 2 corrigiu. Cópia de um documento de trabalho da coordenação: ids de sessão, links de artefatos do claude.ai e caminhos locais foram removidos (`<local>`, `<sessão>`); o conteúdo técnico e as decisões ficam. Não se reescreve — o estado vivo está em [`CURRENT_STATE.md`](../../00-comece-aqui/CURRENT_STATE.md) e [`NEXT_STEPS.md`](../../00-comece-aqui/NEXT_STEPS.md).

> Sessão UI/UX, 11/10/2026. Base: `main` `f3364a5` (com #52, #45, #53, #56, #54). Só leitura: nada no repositório mudou e
> nada foi enviado. Os textos da seção 3 foram escritos **a partir do código do serviço** (arquivo e função citados); o
> revisor confere cada um contra o código na Fase 2.

## Resumo

- **104 server actions** em 22 arquivos de `src/app/(admin)/admin/**/actions.ts` (contadas uma a uma). **80 recebem
  chave e texto proposto** (dinheiro, pedido, estoque, cliente — o que ele vê ou recebe — ou acesso); **24 ficam fora**:
  leitura, prévia, nota interna, triagem interna ou apresentação (seção 4).
- **Hoje, 13 dessas 80 mostram o painel**: preço (tela Preços), publicar/tirar produto (edição), categoria (editar), as 7
  de promoção (salvar pelo assistente, pausar, reativar, encerrar, cancelar agendamento, descartar, data do calendário),
  liberar códigos, e as duas `OpsAction` do pós-venda (`executeCancellationAction` — não pago ou com estorno — e
  reembolsar devolução).
- **Sem painel: 67 ações sensíveis**, as principais:
  - **pedido:** mudar situação, expedição, cancelar, estornar, verificar no Mercado Pago, alocar estoque, ciência;
  - **pós-venda:** decidir solicitação, devolução (autorizar, etiqueta, cancelar, receber, inspecionar, quarentena) e
    estorno manual;
  - **orçamento:** itens, condições, enviar, recusar, reabrir, converter;
  - **catálogo e estoque:** ações rápidas da lista de produtos, preço na edição do produto, preço avançado e faixas,
    opções de venda, kit, identificadores externos, estoque (produto e tela Estoque), custo;
  - **outros:** frete, empresa e políticas, usuários e senhas, atendimento, importação e integração com o ML.
- **Chaves definidas e sem uso:** `inventory.adjust`, `order.ship`, `after_sales.decide`, `support.resolve`,
  `support.escalate` e `promotion.draft`. Esta última está no config, mas o "Salvar rascunho" do assistente não a mostra.
- **5 textos atuais dizem algo diferente do código** (seção 1). Dois são de dinheiro ou pedido: o `after_sales.decide`
  promete "pode reconsiderar" e não pode; o `cancellation.execute` promete que a cobrança "deixa de valer", o que no
  Checkout Pro é só pedido de melhor esforço.
- **Conflito com o #57 (Arquiteto, aberto):** ele mexe em `config/admin-actions.ts` (`cancellation.execute`) e nas
  páginas do pedido e do pós-venda — os três pontos centrais da Fase 2. **Proposta:** a Fase 2 começa depois do merge do
  #57, a partir da `main` com ele; o texto da cobrança retida reaproveita o `HELD_CHARGE_CANCEL` dele.

## 1. Achados: texto atual diferente do código

| # | Chave (hoje) | O texto diz | O código faz | Proposta |
|---|---|---|---|---|
| A1 | `after_sales.decide` | "Pode reconsiderar enquanto nenhum efeito tiver sido executado" (reversível até um evento) | `AFTER_SALES_TRANSITIONS` (`config/after-sales.ts`): aprovado → só "concluída"; recusado e concluída → nada. **Aprovar e recusar não voltam atrás.** O e-mail ao cliente sai a cada mudança (`changeAfterSalesStatus`). | Texto por situação, "Irreversível" para aprovar, recusar e concluir (3.2) |
| A2 | `cancellation.execute` | "a cobrança Pix/boleto em aberto deixa de valer" | O único meio de pagamento é o Checkout Pro (cobrança direta desligada; boleto excluído). `cancelOrderPayment` **pede** o fim do link e o cancelamento das cobranças pendentes, por melhor esforço, e consulta de volta. Nada prova que o link parou (K2). Pagamento que chegar depois vira exceção, com o dinheiro preservado. Cobrança **retida** não é devolvida (R-114, #57). | Texto do 3.1, com a variante da retida (`HELD_CHARGE_CANCEL` do #57) |
| A3 | `order.ship` (sem uso) | "Registrar expedição" irreversível; "cliente recebe o aviso de envio" | `registerShipment` sem "marcar como enviado" só grava os dados (corrigíveis, sem e-mail). Só "Marcar como enviado" muda para Enviado e manda o e-mail (`changeOrderStatus` → `order_shipped`). | Duas chaves: `order.shipment_save` (reversível) e `order.ship` (irreversível) |
| A4 | `refund.execute` | "O dinheiro volta pelo meio de pagamento" | (a) Cobrança do Checkout Pro **não** é estornada pela Infinity (A-10, `CHECKOUT_PRO_REFUND_MESSAGE`): o botão nem aparece e o serviço recusa. (b) O cliente recebe "reembolso iniciado" **na hora do pedido de estorno** (`sendRefundEmail(…,"requested")`), não só na conclusão. (c) O resultado pode ser desconhecido (valor reservado), recusado (nada sai) ou pendente manual. | Texto do 3.1 com as variantes |
| A5 | `inventory.adjust` | "Altera o disponível para venda" | Certo, mas o painel não aparece em nenhum dos dois lugares que ajustam estoque (aba Estoque do produto e tela Estoque). | Ligar nas duas telas (3.4) |

Observações (não são texto do config, mas o dono deve saber):
- **O1 — e-mails de estorno.** Um estorno pelo botão do pedido que conclua na hora pode gerar até três e-mails:
  "reembolso iniciado", "reembolso concluído" (`afterRefundCompleted`) e "pedido estornado" (`refundOrder`, que envia
  `order_refunded`). **Conferir na Fase 2** se o terceiro duplica o segundo. Hoje só afeta o caminho de cobrança direta,
  que está desligado.
- **O2 — cancelar estorno manual não avisa o cliente.** O "reembolso iniciado" já tinha saído; `cancelManualRefund` não
  manda nada. O painel avisa a equipe para falar com o cliente.
- **O3 — cancelar devolução não avisa o cliente.** `cancelReturn` não manda e-mail; a conta mostra "Devolução cancelada".
- **O4 — "Marcar em preparação" é aceito com cancelamento pedido em andamento.** A retenção de expedição só barra
  "enviado" e a expedição. Está correto pela regra (o pedido ainda não saiu), mas o painel diz isso.

## 2. Inventário (tela · botão → server action → serviço · painel hoje → proposta)

Legenda da proposta: **chave** = existente (✔) ou nova (＋); **fora** = sem painel (motivo na seção 4).

### Pedido (`/admin/pedidos/[id]`, `pedidos/actions.ts`)
| Botão | Action → serviço | Hoje | Proposta |
|---|---|---|---|
| Marcar em preparação | `changeStatusAction` → `changeOrderStatus(preparing)` | — | ＋ `order.prepare` |
| Marcar como enviado | `changeStatusAction` → `changeOrderStatus(shipped)` | — | ✔ `order.ship` (texto novo) |
| Confirmar entrega (manual) | `changeStatusAction` → `changeOrderStatus(delivered)` | só confirmação | ＋ `order.deliver` |
| Salvar expedição | `shipmentAction` → `registerShipment` | — | ＋ `order.shipment_save`; com "marcar como enviado" marcado, também `order.ship` |
| Cancelar pedido (não pago) | `cancelAction` → `cancelOrder` → `cancelOrderPayment` + e-mail | só confirmação | ✔ `cancellation.execute` (mesma do pós-venda; texto novo) |
| Estornar (não aparece para Checkout Pro) | `refundAction` → `refundOrder` → `requestRefund` | só confirmação | ✔ `refund.execute` (texto novo) |
| Verificar situação no Mercado Pago (cobrança) | `verifyPaymentCreationAction` → `reconcilePaymentCreation` | — | ＋ `payment.verify` |
| Verificar no Mercado Pago (sessão) | `verifyCheckoutSessionAction` → `verifyCheckoutSessionAsAdmin` | — | ＋ `payment.verify` |
| Verificar devolução no Mercado Pago (exceção) | `verifyExceptionAction` → `verifyExceptionAtGateway` | — | ＋ `payment.verify` |
| Alocar estoque agora | `allocateExceptionStockAction` → `allocateStockForException` | — | ＋ `exception.allocate_stock` |
| Registrar ciência | `acknowledgeExceptionAction` → `acknowledgeException` | só confirmação | ＋ `exception.acknowledge` (compacto) |
| Atualizar rastreio | `refreshTrackingAction` → `refreshTrackingAsAdmin` | — | fora (consulta) |
| Observação interna — Salvar | `noteAction` → `setInternalNote` | — | fora (interno) |

### Pós-venda (`/admin/pos-venda/[id]`, `pos-venda/actions.ts`)
| Botão | Action → serviço | Hoje | Proposta |
|---|---|---|---|
| Em análise / Aprovar / Recusar / Concluir | `changeAfterSalesAction` → `changeAfterSalesStatus` | — | ✔ `after_sales.decide` por situação (texto novo, A1) |
| Cancelar pedido (não pago) | `executeCancellationAction` → `executeCancellation` → `cancelOrderPayment` | ✔ `cancellation.execute` | ✔ texto novo + variante "conclui a solicitação" |
| Cancelar com estorno total | `executeCancellationAction` → `requestRefund(cancellation)` | ✔ `refund.execute` | ＋ `cancellation.refund` (texto próprio) |
| Autorizar devolução | `authorizeReturnAction` → `authorizeReturn` | — | ＋ `return.authorize` |
| Gerar etiqueta de devolução | `reverseShipmentAction(provider)` → `createReturnShipment` | — | ＋ `return.label` |
| Registrar envio manual | `reverseShipmentAction(manual)` → `createReturnShipment` | — | ＋ `return.ship_manual` |
| Cancelar devolução | `cancelReturnAction` → `cancelReturn` | — | ＋ `return.cancel` |
| Registrar recebimento | `receiveReturnAction` → `receiveReturn` | — | ＋ `return.receive` |
| Registrar inspeção | `inspectAction` → `inspectReturnItem` | — | ＋ `return.inspect` |
| Liberar para venda / Descartar (quarentena) | `quarantineAction` → `resolveQuarantine` | — | ＋ `return.quarantine_release` / `return.quarantine_discard` |
| Reembolsar devolução | `refundAction` → `requestRefund(return)` | ✔ `refund.execute` | ✔ texto novo + variante devolução |
| Confirmar estorno manual | `confirmManualRefundAction` → `confirmManualRefund` | — | ＋ `refund.confirm_manual` |
| Cancelar estorno manual | `cancelManualRefundAction` → `cancelManualRefund` | — | ＋ `refund.cancel_manual` |
| Verificar situação no Mercado Pago (estorno) | `verifyRefundAction` → `verifyRefundWithGateway` | — | ＋ `payment.verify` |
| Registrar análise (estorno desconhecido) | `recordUnknownRefundReviewAction` → `recordUnknownRefundReview` | — | ＋ `refund.review_unknown` (compacto) |
| Motivo do estorno feito no MP | `observedRefundNoteAction` → `setObservedRefundNote` | — | fora (só auditoria) |
| Atualizar rastreio (devolução) | `refreshTrackingAction` | — | fora (consulta) |

### Orçamentos (`/admin/orcamentos/[id]`, `orcamentos/actions.ts`)
| Botão | Action → serviço | Hoje | Proposta |
|---|---|---|---|
| Adicionar / alterar / remover item | `addItemAction`, `updateItemAction`, `removeItemAction` → `quotes.service` | — | ＋ `quote.edit` (compacto, por situação) |
| Salvar condições (desconto, frete, validade, nota) | `termsAction` → `updateQuoteTerms` | — | ＋ `quote.edit` |
| Enviar ao cliente | `statusAction(sent)` → `changeQuoteStatus` | — | ＋ `quote.send` |
| Em análise / Recusar / Expirar / Reabrir | `statusAction` → `changeQuoteStatus` | — | ＋ `quote.reject`, `quote.expire`, `quote.reopen` |
| Converter em pedido | `convertAction` → `convertQuoteToOrder` → `placeOrderFromQuote` | — | ＋ `quote.convert` |
| Avisar pelo WhatsApp (#55, aberto) | link `wa.me` (nada no servidor) | — | ＋ `quote.whatsapp` (compacto) quando o #55 entrar |

### Produtos, preços, estoque e custos
| Tela · botão | Action → serviço | Hoje | Proposta |
|---|---|---|---|
| Produto · Publicar / Tirar da loja (edição) | `setStatusAction` → `setProductStatus` | ✔ `product.publish`/`unpublish` | ✔ (manter) |
| Produto · situação Arquivado | `setStatusAction(archived)` | — | ＋ `product.archive` |
| Lista de produtos · Publicar / Tirar do ar (ação rápida) | `quickProductAction` → `setProductStatus` | **—** | ✔ `product.publish`/`unpublish` (compacto, na confirmação da ação rápida) |
| Lista / edição · Destaque | `quickProductAction(feature)` / `updateProductAction` | — | fora (apresentação) |
| Produto · Salvar aba (informações, medidas, venda sob encomenda…) | `updateProductAction` → `updateProduct` | — | ＋ `product.edit_live` (só com o produto publicado) e ＋ `product.backorder` para "vender sem estoque" |
| Produto · Nova opção de venda / Desativar opção | `addOfferAction`, `toggleOfferAction` → `addOffer`/`updateOffer` | — | ＋ `offer.add`, `offer.toggle` |
| Produto · Preço da opção | `setOfferPriceAction` → `setChannelPrice` | **—** | ✔ `price.set` (igual à tela Preços) |
| Preços · Salvar preço | `quickPriceAction` → `setChannelPrice` | ✔ `price.set` | ✔ |
| Preços · Mais opções (promocional com período, atacado, ativo) | `advancedPriceAction` → `setChannelPrice` | só o painel do `price.set` na página | ＋ `price.advanced` |
| Preços · Faixas por quantidade | `tiersAction` → `setPriceTiers` | — | ＋ `price.tiers` |
| Produto (aba Estoque) · Entrada / Saída / Contagem | `adjustStockAction` → `adjustStock` | — | ✔ `inventory.adjust` |
| Estoque · Movimento / Contagem | `movementAction`, `countAction` → `recordMovement`/`recordInventoryCount` | — | ✔ `inventory.adjust` |
| Estoque · Estornar movimento | `reverseAction` → `reverseMovement` | — | ＋ `inventory.reverse` |
| Produto · Kit (adicionar/remover peça) | `add/removeBundleComponentAction` → `setBundleItems` | — | ＋ `bundle.change` |
| Produto · Identificador externo (SKU do ML) | `add/removeAliasAction` → `addAlias`/`removeAlias` | — | ＋ `alias.change` |
| Produto · Fotos (enviar, remover, principal, ordem) | `upload/remove/setPrimary/moveImageAction` | — | fora (apresentação) |
| Produto · Criar | `createProductAction` → `createProduct` | — | fora (nasce rascunho, invisível) |
| Custos · Salvar custo | `setCostAction` → `setProductCost` | — | ＋ `cost.set` |
| Categorias · Editar | `updateCategoryAction` | ✔ `category.change` (compacto) | ✔ |
| Categorias · Criar / Excluir | `create/deleteCategoryAction` | — | ＋ `category.delete` (criar: fora) |
| Marcas · Editar / Excluir | `update/deleteBrandAction` | — | ＋ `brand.change`, `brand.delete` (criar: fora) |

### Promoções (`promocoes/actions.ts`, `promotion-wizard.tsx`)
| Botão | Action → serviço | Hoje | Proposta |
|---|---|---|---|
| Publicar / Salvar alterações (ativa) | `savePromotionAction` | ✔ `promotion.publish` / `update_live` | ✔ |
| Salvar rascunho | `savePromotionAction(draft)` | **—** (chave existe) | ✔ `promotion.draft` (compacto) |
| Pausar / Reativar / Encerrar / Cancelar agendamento / Descartar | `pause/resume/end/unschedule/discardDraftAction` | ✔ | ✔ |
| Calendário · Adicionar / Remover data | `create/deactivateEventAction` | ✔ / — | ✔ / fora (lembrete) |

### Frete, empresa e políticas
| Botão | Action → serviço | Hoje | Proposta |
|---|---|---|---|
| Frete · Origem e retirada | `saveOriginAction` → `setOriginAndPickup` | — | ＋ `shipping.origin` |
| Frete · Adicionar / remover faixa | `add/removeRuleAction` → `add/removeTableRule` | — | ＋ `shipping.table` |
| Frete · Opções da tabela (nome, frete grátis acima de, ativa) | `saveTableOptionsAction` → `setTableOptions` | — | ＋ `shipping.free_above` |
| Frete · Testar cotação | `testQuoteAction` | — | fora (só simula) |
| Empresa · Salvar | `saveCompanyAction` → `updateCompany` | — | ＋ `store.company` |
| Políticas · Publicar | `savePolicyAction` → `updatePolicy` | — | ＋ `store.policy` |

### Acesso (usuários e senhas)
| Botão | Action → serviço | Hoje | Proposta |
|---|---|---|---|
| Usuários · Criar | `createUserAction` → `createUser` | — | ＋ `access.user_create` |
| Usuários · Nova senha provisória | `resetPasswordAction` → `resetUserPassword` | — | ＋ `access.password_reset` |
| Usuários · Papéis | `setRolesAction` → `setUserRoles` | — | ＋ `access.roles` |
| Usuários · Desativar / Reativar | `setActiveAction` → `setUserActive` | — | ＋ `access.deactivate` / `access.reactivate` |
| Trocar a própria senha | `changePasswordAction` → `changeOwnPassword` | — | ＋ `access.own_password` (compacto) |
| Atendimento · Liberar códigos | `unlockCodesAction` | ✔ `customer.unlock_codes` | ✔ |
| Entrar / Sair | `signInAction`, `signOutAction` | — | fora |

### Atendimento (`atendimento/actions.ts`)
| Botão | Action → serviço | Hoje | Proposta |
|---|---|---|---|
| Responder (e "responder e resolver") | `staffReplyAction` → `staffReply` | — | ＋ `support.reply` (compacto) |
| Resolver / Reabrir / Aguardando… | `changeSupportStatusAction` → `changeSupportStatus` | — (chave existe) | ✔ `support.resolve` (+ variante reabrir) |
| Elevar prioridade / Remover elevação | `escalateAction`, `removeEscalationAction` | — (chave existe) | ✔ `support.escalate` |
| Reenviar aviso por e-mail | `resendEmailAction` → `resendDelivery` | — | ＋ `support.resend_email` (compacto) |
| Atribuir / Nota interna | `assignAction`, `internalNoteAction` | — | fora (interno) |

### Importação, integrações, busca, atenção e IA
| Botão | Action → serviço | Hoje | Proposta |
|---|---|---|---|
| Importação · Aplicar | `applyAction` → `applyMercadoLivreSales` | — | ＋ `import.apply` |
| Importação · Desfazer | `rollbackAction` → `rollbackImport` | — | ＋ `import.rollback` |
| Importação · Prévia / Integrações · Ler pedidos | `previewAction`, `readOrdersAction` | — | fora (só prévia) |
| Integrações · Conectar / Desconectar ML | `connect/disconnectAction` | — | ＋ `ml.connect` / `ml.disconnect` |
| Integrações · Sincronizar anúncios | `syncListingsAction` → `syncListings` | — | fora (só lê o ML e atualiza dados externos) |
| Busca · Adicionar / Desativar termo | `addAliasAction`, `deactivateAliasAction` | — | ＋ `search.alias` (compacto) |
| Busca/Atenção · Descartar, mudar estado | `discardAction`, `changeStateAction` | — | fora (triagem interna) |
| Insights/Busca · Gerar análise (IA) | `generateAiAction`, `generateSearchAiAction` | — | fora (só recomenda; nada na loja muda) |

## 3. Textos propostos (a partir do código)

Formato: **Classe · Reversibilidade** — Para o cliente / Na operação / No financeiro / Como desfazer (ou por que não dá).
Os campos `label`, `permission` e `risk` vão no config como hoje.

### 3.1 Pedido e dinheiro

**`order.prepare` — Marcar em preparação** (`changeOrderStatus`, `orders.status`)
- **Classe e reversibilidade:** Sensível · Irreversível.
- **Para o cliente:** na página do pedido e em Minha conta, a situação vira "Em preparação". Não há e-mail.
- **Na operação:** o pedido passa a pedir o registro da expedição. O sistema recusa com: exceção de pagamento sem
  estoque, estorno não concluído, cobrança em disputa ou cobrança que deixou de passar na conferência. Pedido de
  cancelamento em andamento **não** barra este passo, só o envio (O4).
- **No financeiro:** nada (o estoque já foi baixado quando o pagamento entrou).
- **Por que não dá para desfazer:** a situação não volta para "Pago" pelo painel. Nada foi enviado nem cobrado; o pedido
  só segue para a expedição.

**`order.shipment_save` — Salvar expedição (sem "marcar como enviado")** (`registerShipment`)
- **Classe e reversibilidade:** Sensível · Reversível.
- **Para o cliente:** com código de rastreio, ele vê a transportadora e o código no pedido (envio "Postado"); sem código,
  "etiqueta criada". Não há e-mail.
- **Na operação:** grava transportadora, serviço, rastreio e o custo real do envio. Com rastreio automático escolhido, ele
  passa a se atualizar sozinho. O sistema recusa com: cancelamento em andamento, exceção de pagamento, estorno não
  concluído ou disputa.
- **No financeiro:** o custo real do envio entra no lucro do pedido (view de lucro; dado só da equipe).
- **Como desfazer:** salve de novo com os dados certos; o histórico guarda o anterior.

**`order.ship` — Marcar como enviado** (`changeOrderStatus(shipped)`; também pelo "marcar como enviado" da expedição)
- **Classe e reversibilidade:** Sensível · Irreversível.
- **Para o cliente:** recebe o e-mail de pedido enviado, e a situação vira "Enviado".
- **Na operação:** exige a expedição registrada. O sistema recusa com cancelamento em andamento e com as barreiras de
  dinheiro. A partir daqui, cancelar deixa de ser possível: só devolução.
- **No financeiro:** nada direto. Estorno de pedido enviado não devolve a mercadoria ao estoque.
- **Por que não dá para desfazer:** mercadoria enviada não se "desenvia"; o caminho é a devolução (retorno, recebimento,
  inspeção).

**`order.deliver` — Confirmar entrega (manual)** (`changeOrderStatus(delivered)`)
- **Classe e reversibilidade:** Sensível · Irreversível.
- **Para o cliente:** recebe o e-mail de pedido entregue. **A data de hoje passa a ser a data de entrega do pedido**, e é
  dela que o pós-venda conta os 7 dias de arrependimento (CDC art. 49; destaque do R-87).
- **Na operação:** o envio também fica "Entregue", registrado em seu nome como confirmação manual.
- **No financeiro:** nada.
- **Por que não dá para desfazer:** a confirmação fica no histórico. Use só com a entrega confirmada (envio sem rastreio
  automático).

**`cancellation.execute` — Cancelar pedido não pago** (`cancelOrderPayment` + e-mail; pedido e pós-venda)
- **Classe e reversibilidade:** Sensível · Compensável.
- **Para o cliente:** recebe o e-mail de pedido cancelado. Se havia link de pagamento do Mercado Pago aberto, a Infinity
  **pede** o fim do link e o cancelamento das cobranças pendentes, sem garantia de que o link pare. Se o cliente pagar
  depois, o dinheiro aparece neste pedido como pendência, preservado.
- **Na operação:** libera a reserva de estoque (a mercadoria não saiu). O sistema recusa enquanto a cobrança ou o link
  estiverem com resultado não confirmado: use "Verificar" antes.
- **No financeiro:** nada por aqui, porque o pedido não foi pago. **Variante com cobrança retida** (R-114, #57): mostra o
  `HELD_CHARGE_CANCEL.notice` — a retida NÃO é devolvida por este botão.
- **Como compensar:** o pedido cancelado não volta. Se foi engano, faça um pedido novo; o estoque liberado pode ser
  reservado de novo.
- **Variante pós-venda:** a solicitação de cancelamento também é concluída, e o cliente recebe o e-mail da solicitação.

**`cancellation.refund` — Cancelar com estorno total (pós-venda, pedido pago e não enviado)** (`executeCancellation` →
`requestRefund(cancellation)`)
- **Classe e reversibilidade:** Financeira · Irreversível.
- **Para o cliente:** recebe "reembolso iniciado" na hora. Quando concluir, recebe "reembolso concluído", "pedido
  estornado" e o e-mail da solicitação.
- **Na operação:** reserva na hora todo o valor disponível para estorno. Quando o dinheiro volta por inteiro, o pedido vira
  "Estornado", a venda volta ao estoque (a mercadoria não saiu) e a solicitação é concluída. Com a mercadoria já saindo,
  o sistema recusa: o caminho é a devolução.
- **No financeiro:** saída de dinheiro pelo meio de pagamento. Resultado desconhecido deixa o valor reservado (nunca vira
  "falhou"); recusado = nada sai; sem gateway = pendente manual. Cobrança do Checkout Pro: recusado aqui, e o estorno é
  feito no painel do Mercado Pago.
- **Por que não dá para desfazer:** estorno concluído não volta; confira antes.

**`refund.execute` — Estornar pagamento (pedido) / Reembolsar devolução** (`requestRefund`)
- **Classe e reversibilidade:** Financeira · Irreversível.
- **Para o cliente:** recebe "reembolso iniciado" na hora; quando concluir, "reembolso concluído" (pelo pedido, também
  "pedido estornado" — ver O1). O prazo no extrato depende do banco ou da operadora.
- **Na operação:** o valor fica reservado na hora (não pode ser estornado duas vezes). Estorno total concluído → pedido
  "Estornado" e, se a mercadoria não saiu, a venda volta ao estoque. Mercadoria já enviada não volta ao estoque: isso é
  pela devolução.
- **No financeiro:** saída de dinheiro pelo meio de pagamento. Desconhecido = reservado e verificado sem repetir; recusado
  = nada sai; sem gateway = pendente manual.
- **Por que não dá para desfazer:** não existe "desreembolsar".
- **Variante "devolução":** só depois do recebimento, com teto pelos itens recebidos.
- **Variante "Checkout Pro":** o painel não aparece; aparece o aviso "Estorne no painel do Mercado Pago" que já existe
  hoje.

**`refund.confirm_manual` — Confirmar estorno manual** (`confirmManualRefund`)
- **Classe e reversibilidade:** Financeira · Irreversível.
- **Para o cliente:** recebe "reembolso concluído".
- **Na operação:** confirma que alguém devolveu o dinheiro **fora do sistema**. Mesmos efeitos do estorno concluído:
  pedido estornado se for total, venda de volta ao estoque se a mercadoria não saiu, solicitação concluída.
- **No financeiro:** registra a saída (este botão não move dinheiro). Use só com o comprovante.
- **Por que não dá para desfazer:** não dá para "desconfirmar".

**`refund.cancel_manual` — Cancelar estorno manual (ainda não feito)** (`cancelManualRefund`)
- **Classe e reversibilidade:** Sensível · Compensável.
- **Para o cliente:** nada é enviado, mas ele já recebeu "reembolso iniciado": avise pelo atendimento (O2).
- **Na operação:** o estorno pendente é encerrado.
- **No financeiro:** o valor volta a ficar disponível para estorno; nada saiu.
- **Como compensar:** para devolver depois, faça um estorno novo.

**`refund.review_unknown` — Registrar análise de estorno desconhecido** (`recordUnknownRefundReview`) — compacto
- **Classe e reversibilidade:** Segura · Irreversível (fica na auditoria).
- **Para o cliente, na operação e no financeiro:** nada muda. O estorno continua desconhecido e o valor continua
  reservado. A análise só fica registrada em seu nome; não faça outro estorno deste valor.

**`payment.verify` — Verificar no Mercado Pago** (cobrança, sessão, estorno e exceção: `reconcilePaymentCreation`,
`verifyCheckoutSessionAsAdmin`, `verifyRefundWithGateway`, `verifyExceptionAtGateway`)
- **Classe e reversibilidade:** Segura · Irreversível.
- **Para o cliente:** consultar não muda nada. Se o Mercado Pago **confirmar** algo (cobrança aprovada, estorno concluído
  ou recusado, valor devolvido), o sistema aplica pelo fluxo normal, inclusive o e-mail.
- **Na operação:** consulta o Mercado Pago, com intervalo mínimo entre consultas. Consulta sem resposta ou ausência na
  busca não concluem nada; a verificação automática continua.
- **No financeiro:** nunca cobra nem devolve. Um resultado confirmado pode levar o pedido a "pago" (com baixa de estoque) ou
  liberar um valor reservado.
- **Por que não dá para desfazer:** não há o que desfazer; a consulta só registra o que o Mercado Pago já tem.

**`exception.allocate_stock` — Alocar estoque agora** (`allocateStockForException`)
- **Classe e reversibilidade:** Sensível · Compensável.
- **Para o cliente:** recebe o e-mail de pagamento aprovado; o pedido segue para a preparação.
- **Na operação:** aloca o estoque que faltava, mas só se **todo** o faltante estiver disponível; senão nada muda. A
  pendência é encerrada e a expedição liberada.
- **No financeiro:** nada (o dinheiro já tinha entrado).
- **Como compensar:** o estoque se corrige com movimento novo; o pedido não volta à pendência.

**`exception.acknowledge` — Registrar ciência** (`acknowledgeException`) — compacto
- **Classe e reversibilidade:** Segura · Irreversível (registro).
- **Para o cliente, na operação e no financeiro:** nada muda. A pendência continua aberta, a expedição continua barrada, e
  o que foi verificado ou combinado fica registrado em seu nome.

### 3.2 Pós-venda

**`after_sales.decide` — por situação** (`changeAfterSalesStatus`; o cliente recebe e-mail a cada mudança)

| Situação | Classe · Reversib. | Para o cliente | Na operação | Como desfazer |
|---|---|---|---|---|
| Em análise | Segura · Irreversível | e-mail "em análise" | cancelamento: a expedição continua retida | não volta para "Recebida"; siga para aprovar ou recusar |
| Aprovar | Sensível · Irreversível | e-mail "aprovada" | **nada é executado**: cancelar, devolver e estornar são ações separadas; no cancelamento, a expedição continua retida até executar | não volta para "em análise" nem vira "recusada"; só "concluída" |
| Recusar | Sensível · Irreversível | e-mail "recusada" | cancelamento: a retenção da expedição acaba e o pedido pode ser enviado | definitivo; se foi engano, o cliente abre outra solicitação |
| Concluir | Segura · Irreversível | e-mail da conclusão | encerra a solicitação | definitivo |

No financeiro: nada direto, em todas as situações.

**`return.authorize` — Autorizar devolução** (`authorizeReturn`)
- **Classe e reversibilidade:** Sensível · Reversível até o recebimento.
- **Para o cliente:** recebe o e-mail de devolução autorizada.
- **Na operação:** cria a devolução com os itens e as quantidades escolhidos. Nada muda no estoque nem no dinheiro.
- **No financeiro:** nada.
- **Como desfazer:** "Cancelar devolução" até o recebimento.

**`return.label` — Gerar etiqueta de devolução** (`createReturnShipment(provider)`)
- **Classe e reversibilidade:** Financeira · Irreversível.
- **Para o cliente:** recebe o e-mail com a etiqueta.
- **Na operação:** a devolução ganha o envio reverso e o rastreio.
- **No financeiro:** a etiqueta **pode ser cobrada da loja** pela transportadora.
- **Por que não dá para desfazer:** etiqueta emitida não se cancela por aqui, só na transportadora. Com etiqueta emitida,
  a devolução também não se cancela por aqui.

**`return.ship_manual` — Registrar envio manual** — Sensível · Reversível
- **Para o cliente:** vê o envio na conta (sem e-mail).
- **Na operação:** com código, a devolução passa a "em retorno".
- **No financeiro:** nada.
- **Como desfazer:** cancele a devolução antes do recebimento.

**`return.cancel` — Cancelar devolução** (`cancelReturn`)
- **Classe e reversibilidade:** Sensível · Irreversível.
- **Para o cliente:** **não recebe e-mail**; a conta mostra "Devolução cancelada" (avise pelo atendimento — O3).
- **Na operação:** o envio reverso manual é encerrado. O sistema recusa depois do recebimento ou com etiqueta emitida na
  transportadora.
- **No financeiro:** nada.
- **Por que não dá para desfazer:** devolução cancelada não reabre; o cliente abre outra solicitação.

**`return.receive` — Registrar recebimento** (`receiveReturn`)
- **Classe e reversibilidade:** Sensível · Irreversível.
- **Para o cliente:** recebe o e-mail de devolução recebida.
- **Na operação:** registra a quantidade real de cada item. **Não** repõe estoque nem reembolsa; segue para a inspeção.
- **No financeiro:** nada. A partir daqui o reembolso da devolução fica disponível.
- **Por que não dá para desfazer:** o recebimento não volta atrás.

**`return.inspect` — Registrar inspeção** (`inspectReturnItem`)
- **Classe e reversibilidade:** Sensível · Compensável.
- **Para o cliente:** quando todos os itens tiverem decisão, recebe o e-mail de devolução resolvida.
- **Na operação:** "voltar ao estoque" soma ao estoque vendável na hora; "quarentena" separa para decidir depois;
  "avariado" fica fora da venda.
- **No financeiro:** nada (o reembolso é ação separada).
- **Como compensar:** estoque se corrige com movimento novo; a decisão fica no histórico.

**`return.quarantine_release` / `return.quarantine_discard`** — Sensível · Compensável
- **Liberar para venda:** soma ao estoque vendável.
- **Descartar:** fica fora da venda, como perda.
- **Para o cliente:** nada. **No financeiro:** nada direto.
- **Como compensar:** ajuste de estoque.

### 3.3 Orçamentos

**`quote.edit` — Itens e condições** (`add/update/removeQuoteItem`, `updateQuoteTerms`) — compacto, por situação
- **Classe e reversibilidade:** Sensível · Reversível.
- **Para o cliente:** em análise, nada muda para ele. **Enviado:** ele vê os valores novos na hora, e o frete não muda
  depois do envio. **Aceito:** os valores aprovados ficam travados (R-102); reabra para mudar.
- **Na operação:** nada.
- **No financeiro:** define o preço que vale se o orçamento virar pedido.
- **Como desfazer:** altere de novo, enquanto não for aceito ou convertido.

**`quote.send` — Enviar ao cliente** (`changeQuoteStatus(sent)`)
- **Classe e reversibilidade:** Sensível · Irreversível.
- **Para o cliente:** passa a ver o orçamento completo, inclusive o que ele escreveu (R-72), e pode aprovar pelo site com o
  código de acesso até a validade. **Na `main`, nenhum e-mail sai** (o #55 cria o e-mail "orçamento pronto" e o botão do
  WhatsApp).
- **Na operação:** exige itens com preço, frete definido e validade futura. O frete trava.
- **No financeiro:** nada até a conversão.
- **Por que não dá para desfazer:** não volta para "em análise"; para mudar, edite (o cliente vê na hora) ou marque como
  recusado ou expirado.

**`quote.reject` / `quote.expire`** — Segura · Reversível
- **Para o cliente:** nada é enviado; ele vê a situação no site e não pode mais aprovar.
- **Na operação e no financeiro:** nada.
- **Como desfazer:** volte para "em análise"; a decisão antiga fica no histórico.

**`quote.reopen` — Reabrir orçamento aceito** — Sensível · Compensável
- **Para o cliente:** perde a aprovação que tinha dado.
- **Na operação:** apaga a foto dos valores aprovados (R-102). Para virar pedido, envie de novo e o cliente aprova outra
  vez.
- **No financeiro:** nada.
- **Como compensar:** reenvie para aprovação.

**`quote.convert` — Converter em pedido** (`placeOrderFromQuote`)
- **Classe e reversibilidade:** Sensível · Compensável.
- **Para o cliente:** recebe o e-mail de pedido recebido e pode pagar pela página do pedido.
- **Na operação:** cria o pedido "aguardando pagamento" com os valores aprovados e reserva o estoque (a reserva vence no
  prazo normal). O orçamento vira "convertido", definitivo; converter de novo devolve o mesmo pedido.
- **No financeiro:** nada até o pagamento.
- **Como compensar:** cancele o pedido; o orçamento não volta.

**`quote.whatsapp`** (quando o #55 entrar) — Segura · Irreversível
- **Para o cliente:** abre o WhatsApp com a mensagem pronta; o envio é seu, no WhatsApp.
- **Na operação e no financeiro:** nada no sistema.

### 3.4 Catálogo, preço, estoque e custo

**`product.archive`** — Sensível · Reversível
- **Para o cliente:** o produto some da loja e da busca; os pedidos antigos continuam.
- **Na operação:** sai de linha, mantido pelo histórico.
- **No financeiro:** nada.
- **Como desfazer:** publique de novo, se ainda estiver completo.

**`product.edit_live`** (só com o produto publicado) — Sensível · Reversível, compacto
- **Para o cliente:** nome, descrição, prazo e medidas mudam na loja na hora. Peso e medidas mudam a cotação de frete dos
  próximos pedidos.
- **Na operação:** pedidos já feitos guardam nome, SKU e preço da venda.
- **No financeiro:** nada direto.
- **Como desfazer:** salve de novo.

**`product.backorder` — Vender sem estoque (sob encomenda)** — Sensível · Reversível
- **Para o cliente:** pode comprar mesmo com o estoque zerado.
- **Na operação:** o checkout aceita pedidos acima do disponível; a reserva e o prazo de despacho ficam por conta da
  equipe.
- **No financeiro:** nada direto.
- **Como desfazer:** desligue; os pedidos já feitos continuam.

**`offer.add` — Nova opção de venda** — Segura · Reversível
- **Para o cliente:** nada até ela ter preço e estar ativa.
- **Na operação e no financeiro:** nada.
- **Como desfazer:** desative a opção.

**`offer.toggle` — Desativar / reativar opção de venda** — Sensível · Reversível
- **Para o cliente:** desativada, some da loja, e carrinhos com ela avisam que não está disponível.
- **Na operação:** pedidos já feitos seguem.
- **No financeiro:** nada.
- **Como desfazer:** reative.

**`price.set`** (existente) — ligar também em "Preço da opção" da edição do produto (mesmo serviço).

**`price.advanced` — Promocional com período, atacado, preço ativo** — Financeira · Reversível até um evento
- **Para o cliente:** o preço promocional vale no período; o de atacado, a partir da quantidade mínima. Preço inativo tira
  a opção de venda da loja.
- **Na operação:** nada.
- **No financeiro:** receita por unidade muda.
- **Como desfazer:** altere de novo; pedidos feitos mantêm o preço pago.

**`price.tiers` — Faixas por quantidade** — Financeira · Reversível até um evento
- **Para o cliente:** preço por unidade menor a partir de cada quantidade.
- **Na operação:** nada.
- **No financeiro:** receita por unidade muda nas compras maiores.
- **Como desfazer:** altere as faixas; pedidos feitos mantêm o preço.

**`inventory.adjust`** (existente) — ligar na aba Estoque do produto e na tela Estoque (entrada, saída, contagem).

**`inventory.reverse` — Estornar movimento de estoque** — Sensível · Compensável
- **Para o cliente:** muda a disponibilidade na loja.
- **Na operação:** cria um movimento inverso que referencia o original (o movimento errado não se apaga).
- **No financeiro:** nada direto.
- **Como compensar:** novo movimento.

**`bundle.change` — Composição do kit** — Sensível · Reversível
- **Para o cliente:** a disponibilidade do kit passa a seguir as peças novas.
- **Na operação:** as próximas vendas do kit reservam e baixam as peças novas; pedidos já feitos não mudam.
- **No financeiro:** o custo do kit muda nos próximos pedidos.
- **Como desfazer:** volte a composição.

**`alias.change` — Identificador externo (SKU do ML)** — Sensível · Reversível
- **Para o cliente:** nada.
- **Na operação:** muda a qual produto as próximas vendas importadas do ML são atribuídas; importações já aplicadas não
  mudam.
- **No financeiro:** os relatórios por produto das próximas importações seguem o vínculo novo.
- **Como desfazer:** troque o identificador.

**`cost.set` — Custo do produto** — Financeira · Compensável
- **Para o cliente:** nada.
- **Na operação:** nada.
- **No financeiro:** novo custo a partir de agora (versionado). Margem e lucro das **próximas** vendas usam este valor; as
  já feitas guardam o custo da data.
- **Como compensar:** informe outro custo; o histórico fica.

**`category.delete` / `brand.delete` / `brand.change`** — Estrutural
- Categoria: some da navegação. O sistema recusa com produtos ou subcategorias.
- Marca: o nome muda nos produtos da loja; excluir é recusado com produtos.
- Reversibilidade: excluir marca é **irreversível** (apagada de vez); excluir categoria é reversível pelo banco (exclusão
  lógica), mas não pelo painel.

### 3.5 Frete, empresa e políticas

**`shipping.origin` — Origem e retirada** — Sensível · Reversível
- **Para o cliente:** muda o frete calculado e a opção de retirada no checkout dos próximos pedidos.
- **Na operação:** nada.
- **No financeiro:** frete cobrado muda nos próximos pedidos.
- **Como desfazer:** salve de novo.

**`shipping.table` — Faixas da tabela** — Financeira · Reversível
- **Para o cliente:** o valor do frete pela tabela (reserva quando a cotação real falha) muda para as faixas de CEP e peso.
- **Na operação:** nada.
- **No financeiro:** frete cobrado muda.
- **Como desfazer:** remova ou recrie a faixa.

**`shipping.free_above` — Frete grátis acima de um valor / tabela ativa** — Financeira · Reversível
- **Para o cliente:** pedidos acima do valor saem com frete grátis.
- **Na operação:** nada.
- **No financeiro:** a loja paga esse frete.
- **Como desfazer:** apague o valor (sem frete grátis).

**`store.company` — Dados da empresa** — Sensível · Reversível
- **Para o cliente:** contato, WhatsApp e dados mostrados na loja mudam na hora; campo vazio volta a "pendente".
- **Na operação e no financeiro:** nada.
- **Como desfazer:** salve de novo.

**`store.policy` — Publicar política** — Sensível · Reversível
- **Para o cliente:** o texto vale na loja na hora (troca, privacidade…; é compromisso com o cliente). Texto vazio deixa a
  política pendente.
- **Na operação e no financeiro:** nada.
- **Como desfazer:** publique o texto anterior.

### 3.6 Acesso

**`access.user_create`** — Sensível · Reversível
- **Para quem entra:** a pessoa entra no painel com os papéis escolhidos, usando a senha provisória mostrada uma vez, e
  troca a senha no primeiro acesso.
- **Na operação:** passa a agir conforme os papéis.
- **No financeiro:** conforme os papéis (ex.: estorno só com `refunds.execute`).
- **Como desfazer:** desative o usuário.

**`access.password_reset`** — Sensível · Irreversível
- **Para quem entra:** a senha anterior deixa de funcionar na hora; a nova provisória é mostrada uma vez.
- **Na operação:** passe a senha à pessoa por um canal seguro.
- **Por que não dá para desfazer:** a senha antiga não volta.

**`access.roles`** — Sensível · Reversível
- **Para quem entra:** os papéis novos valem a partir da próxima página que a pessoa abrir.
- **Na operação:** o sistema recusa tirar o último administrador ou o seu próprio papel de administrador.
- **Como desfazer:** troque de novo.

**`access.deactivate` / `access.reactivate`** — Sensível · Reversível
- **Para quem entra:** desativar encerra o acesso na hora.
- **Na operação:** o sistema recusa desativar a si mesmo ou o último administrador.
- **Como desfazer:** reative.

**`access.own_password`** — compacto
- Todas as sessões, inclusive esta, deixam de valer, e você entra de novo com a senha nova.

### 3.7 Atendimento

**`support.reply`** — compacto
- **Para o cliente:** vê a resposta na conta e recebe aviso por e-mail, se já abriu o aviso anterior.
- **"Responder e resolver":** também resolve o atendimento.
- **Na operação:** não altera pedido, pagamento ou devolução.

**`support.resolve`** (existente)
- Texto atual confere com o código (`changeSupportStatus` resolvido → e-mail).
- Acrescentar a variante "Reabrir": o cliente não recebe e-mail; o atendimento volta para a fila.

**`support.escalate`** (existente) — confere; ligar no botão.

**`support.resend_email`** — compacto
- Reenvia o aviso ao cliente. Aviso já entregue é recusado (não duplica).

### 3.8 Importação e integração

**`import.apply` — Aplicar importação de vendas do ML** — Financeira · Reversível até um evento
- **Para o cliente:** nada.
- **Na operação:** cria as vendas do ML no sistema. Pedido já importado é pulado; pedido com linha inválida é pulado
  inteiro. Nada de estoque, produto ou anúncio.
- **No financeiro:** faturamento, custos, tarifas e lucro do período passam a incluir essas vendas.
- **Como desfazer:** "Desfazer importação", enquanto nada posterior depender dela.

**`import.rollback`** — Financeira · Irreversível
- **No financeiro:** as vendas importadas saem dos relatórios.
- **Por que não dá para desfazer:** para voltar, gere a prévia e aplique de novo.

**`ml.connect` / `ml.disconnect`** — Sensível · Reversível
- **Conectar:** a loja passa a ler anúncios e pedidos do ML com esta conta (token guardado cifrado; só leitura).
- **Desconectar:** a leitura para; nada é apagado.
- **Como desfazer:** conecte ou desconecte de novo.

**`search.alias`** — compacto
- **Para o cliente:** a busca da loja passa a entender o termo (ou deixa de entender ao desativar). O histórico fica.

## 4. Fora do painel (e por quê)

- **Só consulta ou prévia:** atualizar rastreio, testar cotação de frete, prévia de importação, ler pedidos do ML,
  sincronizar anúncios (só dados externos), prévia de promoção.
- **Só interno, sem efeito para o cliente, o dinheiro ou o estoque:** observação interna do pedido, nota interna e
  atribuição do atendimento, triagem do Centro de Atenção, descartar insight, motivo de estorno observado, gerar análise
  de IA (só recomenda).
- **Apresentação, sem dinheiro nem acesso:** fotos do produto, destaque, criar produto (nasce rascunho), criar categoria
  ou marca, remover data do calendário.
- **Entrar e sair.**

Se o dono quiser o painel também nesses casos, basta uma linha "Nada muda para o cliente, a operação ou o dinheiro" e a
chave correspondente.

## 5. Proposta para a Fase 2 (depois do OK)

1. **Uma fonte só:** todas as chaves acima em `config/admin-actions.ts`. Variantes por situação ficam como sub-chaves
   (`after_sales.decide.approved`…) ou campo `variants`. O painel continua sendo o `ImpactPanel`/`OpsAction` de hoje.
2. **"Situações futuras":** um registro `ACTION_IMPACT` que mapeia **cada server action exportada** do painel para uma
   chave ou para `{ fora: "motivo" }`. Um teste lê os `actions.ts` do painel e falha se surgir uma action sem
   classificação. Outro teste confere que toda chave usada existe e que toda chave sensível aparece em alguma tela.
3. **Telas:** painel compacto nas ações rápidas (lista de produtos, botões de situação) e completo nas de dinheiro,
   pedido e acesso. Sem mudança de regra nos serviços: nenhum efeito muda, só o que a tela explica.
4. **Ordem:** começar depois do merge do #57 (mesmo `admin-actions.ts` e mesmas páginas) e com o #55 decidido
   (`quote.send`/`quote.whatsapp`).
5. **Capturas** em `coordenacao\capturas\impacto\` (computador 1280 e celular 390) para o "sim" do dono. O revisor
   confere cada texto contra o serviço citado aqui.

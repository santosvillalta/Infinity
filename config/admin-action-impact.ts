/**
 * REGISTRO de TODA server action do painel × painel de impacto (pedido do dono, 11/10/2026;
 * docs/03-funcionalidades/PAINEL_IMPACTO_ACOES.md). Chave = "<pasta em src/app/(admin)/admin>/<função exportada>" (raiz = ".").
 * Valor = as chaves de `ADMIN_ACTIONS` que a tela mostra para essa action, ou `{ fora }` com o motivo de não ter painel.
 * `link:` = botão da tela que NÃO é server action (ex.: abre o WhatsApp) mas tem painel.
 * O teste `config/__tests__/admin-action-impact.test.ts` falha se surgir action do painel sem entrada aqui ("situações futuras").
 */
import type { AdminActionKey } from "./admin-actions";

export type ActionImpact = readonly AdminActionKey[] | { fora: string };

const CONSULTA = { fora: "Só consulta ou prévia: nada é gravado." } as const;
/** conferência de 39be60e (B9): a prévia grava o próprio registro (imports + import_rows) — não é "nada é gravado" */
const PREVIA = { fora: "Prévia: grava só o registro da prévia (para conferir antes de aplicar); nenhum pedido, item, produto, custo, estoque ou dinheiro muda." } as const;
const INTERNO = { fora: "Só interno (equipe): não muda nada para o cliente, o dinheiro, o pedido, o estoque ou o acesso." } as const;
const APRESENTACAO = { fora: "Só apresentação do catálogo: sem dinheiro, pedido, estoque ou acesso." } as const;

export const ACTION_IMPACT: Record<string, ActionImpact> = {
  // ---------------------------------------------------------------- entrar e sair
  "./signInAction": { fora: "Entrar no painel: a própria autenticação." },
  "./signOutAction": { fora: "Sair do painel: encerra só a sua sessão." },
  "./verifyLoginCodeAction": { fora: "Entrar no painel: 2º passo (código do celular) da própria autenticação." },
  "trocar-senha/changePasswordAction": ["access.own_password"],
  // ---------------------------------------------------------------- pedido
  "pedidos/changeStatusAction": ["order.prepare", "order.ship", "order.deliver"],
  "pedidos/shipmentAction": ["order.shipment_save", "order.ship"],
  "frete/savePickupExpressAction": ["shipping.pickup_express"],
  "pedidos/collectPickupAction": ["order.pickup_collect"],
  "pedidos/resetPickupCodeAction": ["order.pickup_code_reset"],
  "pedidos/markPickupReadyAction": ["order.prepare"],
  "pedidos/cancelAction": ["cancellation.execute"],
  "pedidos/refundAction": ["refund.execute"],
  "pedidos/noteAction": INTERNO,
  // ---------------------------------------------------------------- cupons (docs/03-funcionalidades/CUPONS_PAINEL.md)
  "cupons/createCouponAction": ["coupon.save"],
  "cupons/updateCouponAction": ["coupon.save"],
  "cupons/pauseCouponAction": ["coupon.pause"],
  "cupons/resumeCouponAction": ["coupon.resume"],
  "pedidos/verifyPaymentCreationAction": ["payment.verify"],
  "pedidos/verifyCheckoutSessionAction": ["payment.verify"],
  "pedidos/verifyExceptionAction": ["exception.verify"],
  "pedidos/allocateExceptionStockAction": ["exception.allocate_stock"],
  "pedidos/acknowledgeExceptionAction": ["exception.acknowledge"],
  // ---------------------------------------------------------------- pós-venda
  "pos-venda/changeAfterSalesAction": ["after_sales.decide.under_review", "after_sales.decide.approved", "after_sales.decide.rejected", "after_sales.decide.completed", "after_sales.decide.completed_cancel"],
  "pos-venda/executeCancellationAction": ["cancellation.execute", "cancellation.refund"],
  "pos-venda/authorizeReturnAction": ["return.authorize"],
  "pos-venda/reverseShipmentAction": ["return.label", "return.ship_manual"],
  "pos-venda/cancelReturnAction": ["return.cancel"],
  "pos-venda/receiveReturnAction": ["return.receive"],
  "pos-venda/inspectAction": ["return.inspect"],
  "pos-venda/quarantineAction": ["return.quarantine_release", "return.quarantine_discard"],
  "pos-venda/refundAction": ["refund.return"],
  "pos-venda/confirmManualRefundAction": ["refund.confirm_manual"],
  "pos-venda/cancelManualRefundAction": ["refund.cancel_manual"],
  "pos-venda/verifyRefundAction": ["refund.verify"],
  "pos-venda/recordUnknownRefundReviewAction": ["refund.review_unknown"],
  "pos-venda/observedRefundNoteAction": { fora: "Motivo de um estorno feito no Mercado Pago: só auditoria, sem efeito em valores." },
  // revisão do #59 (B9): grava eventos e avança o envio/devolução — não é "só consulta" (usada no pedido e no pós-venda)
  "pos-venda/refreshTrackingAction": ["tracking.refresh"],
  // ---------------------------------------------------------------- orçamentos
  "orcamentos/addItemAction": ["quote.edit", "quote.edit_sent"],
  "orcamentos/updateItemAction": ["quote.edit", "quote.edit_sent"],
  "orcamentos/removeItemAction": ["quote.edit", "quote.edit_sent"],
  "orcamentos/termsAction": ["quote.edit", "quote.edit_accepted", "quote.edit_sent"],
  "orcamentos/statusAction": ["quote.start", "quote.send", "quote.send_offline", "quote.reject", "quote.expire", "quote.reopen", "quote.reject_accepted", "quote.expire_accepted"],
  "orcamentos/convertAction": ["quote.convert"],
  "link:orcamentos/avisar-whatsapp": ["quote.whatsapp"],
  // ---------------------------------------------------------------- catálogo, preço, estoque e custo
  "produtos/createProductAction": { fora: "Produto novo nasce como rascunho: não aparece na loja até ser publicado (com painel)." },
  "produtos/updateProductAction": ["product.edit_live", "product.category"],
  "produtos/setStatusAction": ["product.publish", "product.unpublish", "product.archive"],
  "produtos/quickProductAction": ["product.publish", "product.unpublish"],
  "produtos/addOfferAction": ["offer.add"],
  "produtos/toggleOfferAction": ["offer.toggle"],
  "produtos/setOfferPriceAction": ["price.set"],
  "produtos/adjustStockAction": ["inventory.adjust"],
  "produtos/addBundleComponentAction": ["bundle.change"],
  "produtos/removeBundleComponentAction": ["bundle.change"],
  "produtos/addAliasAction": ["alias.change"],
  "produtos/removeAliasAction": ["alias.change"],
  "produtos/removeImageAction": APRESENTACAO,
  "produtos/setPrimaryImageAction": APRESENTACAO,
  "produtos/moveImageAction": APRESENTACAO,
  "precos/quickPriceAction": ["price.set"],
  "precos/advancedPriceAction": ["price.advanced"],
  "precos/tiersAction": ["price.tiers"],
  "estoque/stockDisplayAction": ["stock.display_threshold"],
  "estoque/movementAction": ["inventory.adjust"],
  "estoque/countAction": ["inventory.adjust"],
  "estoque/reverseAction": ["inventory.reverse"],
  "custos/setCostAction": ["cost.set"],
  "categorias/createCategoryAction": { fora: "Categoria nova nasce vazia: nada muda para quem compra até receber produtos." },
  "categorias/updateCategoryAction": ["category.change"],
  "categorias/deleteCategoryAction": ["category.delete"],
  "marcas/createBrandAction": { fora: "Marca nova nasce sem produtos: nada muda para quem compra." },
  "marcas/updateBrandAction": ["brand.change"],
  "marcas/deleteBrandAction": ["brand.delete"],
  // ---------------------------------------------------------------- promoções
  "promocoes/previewPromotionAction": CONSULTA,
  "promocoes/savePromotionAction": ["promotion.draft", "promotion.publish", "promotion.update_live"],
  "promocoes/pausePromotionAction": ["promotion.pause"],
  "promocoes/resumePromotionAction": ["promotion.resume"],
  "promocoes/endPromotionAction": ["promotion.end"],
  "promocoes/unschedulePromotionAction": ["promotion.unschedule"],
  "promocoes/discardDraftAction": ["promotion.discard"],
  "promocoes/createEventAction": ["calendar.event"],
  "promocoes/deactivateEventAction": { fora: "Remove um lembrete do calendário: nenhum preço muda." },
  // ---------------------------------------------------------------- frete, empresa e políticas
  "frete/saveOriginAction": ["shipping.origin"],
  "frete/saveDispatchDaysAction": ["shipping.dispatch_days"],
  "frete/addRuleAction": ["shipping.table"],
  "frete/removeRuleAction": ["shipping.table"],
  "frete/saveTableOptionsAction": ["shipping.table"],
  "frete/saveFreeShippingAction": ["shipping.free_above"],
  "frete/testQuoteAction": CONSULTA,
  "empresa/saveCompanyAction": ["store.company"],
  "empresa/savePolicyAction": ["store.policy"],
  "empresa/saveOwnerNoticesAction": ["store.owner_notices"],
  "empresa/saveAlertsEmailAction": ["store.security_alerts"],
  // ---------------------------------------------------------------- acesso
  "usuarios/createUserAction": ["access.user_create"],
  "usuarios/resetPasswordAction": ["access.password_reset"],
  "usuarios/setRolesAction": ["access.roles"],
  "usuarios/setActiveAction": ["access.deactivate", "access.reactivate"],
  "atendimento/codigos/unlockCodesAction": ["customer.unlock_codes"],
  // LGPD, PR-L4: registro dos pedidos do titular (só máscara do e-mail; código do celular de novo)
  "privacidade/registerRequestAction": ["privacy.request_create"],
  "privacidade/changeRequestStatusAction": ["privacy.request_status"],
  "usuarios/resetMfaAction": ["access.mfa_reset"],
  "usuarios/revokeAllSessionsAction": ["access.revoke_all_sessions"],
  // ---------------------------------------------------------------- a própria segurança (B1 — R-02)
  "seguranca/confirmMfaAction": ["access.mfa_enroll"],
  "seguranca/startMfaChangeAction": ["access.mfa_change"],
  "seguranca/regenerateRecoveryCodesAction": ["access.recovery_regenerate"],
  "seguranca/revokeSessionAction": ["access.session_revoke"],
  "seguranca/revokeOtherSessionsAction": ["access.session_revoke"],
  // ---------------------------------------------------------------- atendimento
  "atendimento/staffReplyAction": ["support.reply"],
  "atendimento/internalNoteAction": INTERNO,
  "atendimento/changeSupportStatusAction": ["support.resolve", "support.status"],
  "atendimento/assignAction": INTERNO,
  "atendimento/escalateAction": ["support.escalate"],
  "atendimento/removeEscalationAction": ["support.deescalate"],
  "atendimento/resendEmailAction": ["support.resend_email"],
  // "Falar com o cliente" (docs/03-funcionalidades/FALAR_COM_O_CLIENTE.md): bloco único nas telas do orçamento e do pedido
  "atendimento/staffConversationAction": ["support.staff_message"],
  // ---------------------------------------------------------------- importação, integração, busca, atenção e IA
  "importacao/previewAction": PREVIA,
  "importacao/applyAction": ["import.apply"],
  "importacao/rollbackAction": ["import.rollback"],
  "produtos/planilha/previewCatalogAction": PREVIA,
  "produtos/planilha/applyCatalogAction": ["catalog_import.apply"],
  "produtos/planilha/rollbackCatalogAction": ["catalog_import.rollback"],
  "integracoes/connectAction": ["ml.connect"],
  "integracoes/disconnectAction": ["ml.disconnect"],
  "integracoes/syncListingsAction": { fora: "Só lê os anúncios do Mercado Livre e atualiza os dados externos: nada muda na loja nem no canal." },
  "integracoes/readOrdersAction": PREVIA,
  "busca/addAliasAction": ["search.alias"],
  "busca/deactivateAliasAction": ["search.alias"],
  "busca/discardAction": INTERNO,
  "busca/generateSearchAiAction": { fora: "Análise por IA: só recomenda; nada na loja muda." },
  "insights/generateAiAction": { fora: "Análise por IA: só recomenda; nada na loja muda." },
  "atencao/changeStateAction": INTERNO,
  "pacotes/saveMaintenancePlansAction": ["store.maintenance_plans"],
  // ---------------------------------------------------------------- Trabalhos / portfólio (docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §3)
  "trabalhos/createCaseAction": { fora: "Cria um RASCUNHO do trabalho: nada aparece na loja até publicar; sem dinheiro, pedido, estoque ou acesso." },
  "trabalhos/updateCaseAction": APRESENTACAO,
  "trabalhos/publishCaseAction": ["portfolio.publish"],
  "trabalhos/unpublishCaseAction": ["portfolio.unpublish"],
  "trabalhos/moveCaseAction": APRESENTACAO,
  "trabalhos/deleteCaseAction": ["portfolio.delete"],
  "trabalhos/removeMediaAction": ["portfolio.media_remove"],
  "trabalhos/moveMediaAction": APRESENTACAO,
  "trabalhos/updateMediaAction": APRESENTACAO,
  // tipos de serviço dos Trabalhos (TRABALHOS_E_MANUTENCAO.md §12): só nomes de apresentação; tipo em uso não sai (FK) e sempre fica um ativo
  "trabalhos/tipos/createKindAction": APRESENTACAO,
  "trabalhos/tipos/updateKindAction": APRESENTACAO,
  "trabalhos/tipos/setKindActiveAction": APRESENTACAO,
  "trabalhos/tipos/moveKindAction": APRESENTACAO,
  "trabalhos/tipos/deleteKindAction": { fora: "Apaga só um nome de tipo que NENHUM trabalho usa (o banco recusa tipo em uso): sem dinheiro, pedido, estoque, cliente ou acesso." },
  // ---------------------------------------------------------------- perguntas públicas (docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md §2.2)
  "perguntas/publishQuestionAction": ["product_question.publish"],
  "perguntas/editAnswerAction": ["product_question.edit_answer"],
  "perguntas/privateQuestionAction": ["product_question.private"],
  "perguntas/rejectQuestionAction": ["product_question.reject"],
  "perguntas/unpublishQuestionAction": ["product_question.unpublish"],
  "perguntas/toggleQuestionsAction": ["store.product_questions"],
  // ---------------------------------------------------------------- avaliações (PR 3 — mesmo documento, §2.2 e §5)
  "avaliacoes/replyReviewAction": ["product_review.reply"],
  "avaliacoes/hideReviewTextAction": ["product_review.hide_text"],
  "avaliacoes/showReviewTextAction": ["product_review.show_text"],
  "avaliacoes/toggleReviewsAction": ["store.product_reviews"],
};

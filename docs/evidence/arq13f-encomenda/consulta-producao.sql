-- R-175 (docs/04-pagamentos/ARQ13F_ENCOMENDA_PAGAMENTO.md) — algum pedido sob encomenda já teve o pagamento aprovado e não confirmado?
-- SOMENTE LEITURA (só SELECT, dentro de uma transação READ ONLY). Rodar com autorização escrita do dono, no banco da loja.
-- Não mostra e-mail, nome, endereço nem CPF do cliente: só número do pedido, valores e situação. Janela: desde a abertura (26/10/2026).
--
-- O que acontece HOJE (provado no _test com o código da main, docs/evidence/arq13f-encomenda/comportamento-hoje.log):
--   1ª tentativa de confirmar (aviso do MP, polling, descoberta do Checkout Pro) → o banco recusa → tudo volta: pedido "aguardando
--   pagamento", pagamento "pending". O MP reenvia; cada tentativa falha enquanto a reserva estiver ativa.
--   Depois que a reserva vence (30 min; até 60 min se a criação da cobrança ficou em dúvida), a tentativa seguinte PASSA: o pedido vira
--   "pago" COM a exceção aberta `paid_without_stock` (bloqueia o envio). O cliente NÃO recebe o e-mail de pagamento aprovado e o dono
--   NÃO recebe o aviso de venda. Nada é cancelado sozinho. Se o cliente cancelou o pedido antes, vira `paid_on_cancelled_order` (R-37).
BEGIN TRANSACTION READ ONLY;

-- 1) Ainda TRAVADOS agora: o Mercado Pago APROVOU a cobrança (Checkout Pro registra a cobrança numa transação anterior) e o pagamento
--    local NÃO está aprovado.
SELECT o.number AS pedido, o.status AS situacao_pedido, p.status AS pagamento_local, c.external_id AS cobranca_mp,
       c.provider_status AS status_mp, c.amount_cents AS valor_centavos, c.queried_at AS consultado_em, c.observations AS consultas
  FROM checkout_charge_observations c
  JOIN payments p ON p.id = c.payment_id
  JOIN orders o   ON o.id = p.order_id
 WHERE c.verdict = 'linked' AND c.provider_status = 'approved'
   AND p.status NOT IN ('approved', 'partially_refunded', 'refunded', 'chargeback')
   AND o.created_at >= '2026-10-26'
 ORDER BY c.queried_at DESC;

-- 2) JÁ AFETADOS (o caminho de hoje depois que a reserva vence): pedidos pagos com exceção de estoque ou pagos em pedido cancelado,
--    que têm item SOB ENCOMENDA. Cada um teve o cliente cobrado sem e-mail de confirmação e sem aviso de venda ao dono.
SELECT o.number AS pedido, o.status AS situacao_pedido, e.kind AS excecao, e.status AS situacao_excecao, e.opened_at AS aberta_em,
       o.total_cents AS total_centavos,
       (SELECT string_agg(DISTINCT pr.sku, ', ') FROM stock_reservations r JOIN products pr ON pr.id = r.product_id
         WHERE r.order_id = o.id AND pr.allow_backorder) AS itens_sob_encomenda
  FROM payment_exceptions e
  JOIN orders o ON o.id = e.order_id
 WHERE e.kind IN ('paid_without_stock', 'paid_on_cancelled_order') AND e.opened_at >= '2026-10-26'
   AND EXISTS (SELECT 1 FROM stock_reservations r JOIN products pr ON pr.id = r.product_id WHERE r.order_id = o.id AND pr.allow_backorder)
 ORDER BY e.opened_at DESC;

-- 3) Avisos do Mercado Pago que falharam ao aplicar (o erro genérico que o webhook grava). Sem processed_at = ainda pendente.
SELECT w.received_at AS recebido_em, w.processed_at AS concluido_em, w.body->>'dataId' AS recurso_mp, w.body->>'type' AS tipo, w.error AS erro
  FROM webhook_inbox w
 WHERE w.received_at >= '2026-10-26' AND w.error LIKE 'falha ao consultar/aplicar%'
 ORDER BY w.received_at DESC LIMIT 100;

-- 4) Pedidos "aguardando pagamento" com item SOB ENCOMENDA sem físico para a reserva (se o cliente pagou, está na consulta 1).
SELECT o.number AS pedido, o.created_at AS criado_em, o.total_cents AS total_centavos, pr.sku, r.quantity AS reservado, r.status AS reserva,
       COALESCE((SELECT sum(m.quantity) FROM inventory_movements m WHERE m.product_id = pr.id), 0) AS fisico,
       (SELECT string_agg(p.status::text, ', ') FROM payments p WHERE p.order_id = o.id) AS pagamentos
  FROM orders o
  JOIN stock_reservations r ON r.order_id = o.id
  JOIN products pr ON pr.id = r.product_id
 WHERE o.status = 'awaiting_payment' AND pr.allow_backorder AND o.created_at >= '2026-10-26'
   AND r.status = 'active'                      -- B-7 da revisão do #188: só a reserva viva (sem as liberadas/consumidas do mesmo pedido)
   AND COALESCE((SELECT sum(m.quantity) FROM inventory_movements m WHERE m.product_id = pr.id), 0) < r.quantity
 ORDER BY o.created_at DESC;

-- 5) Contexto: quantos produtos publicados vendem sob encomenda hoje.
SELECT count(*) AS produtos_sob_encomenda_publicados FROM products WHERE allow_backorder AND status = 'active' AND deleted_at IS NULL;

ROLLBACK;

-- RESULTADO EM PRODUÇÃO: rodou em 31/10/2026 (Arquiteto 19, autorização escrita do dono, main 59a31be4 no servidor, antes do deploy do
-- #188): consultas 1 a 4 com 0 linhas (nenhum pedido travado, nenhuma exceção, nenhum aviso do MP com falha); consulta 5 = 0 produtos
-- publicados sob encomenda — o R-175 não podia ocorrer em produção até alguém ligar a encomenda. A correção entrou no ar com a main
-- 729e190f em 01/11/2026.

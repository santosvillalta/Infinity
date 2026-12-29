/** Testes de integração com o banco real (DATABASE_URL). Cada arquivo limpa o que criou. */
import { db } from "@/lib/db";
export { db };

/** Trava de segurança: TRUNCATE só em banco cujo nome termina em `_test` (ex.: `infinity_store_test`).
 *  Sem `.env.test`, `env-setup.ts` cairia no `.env` de desenvolvimento — e isto apagaria tudo. */
async function assertTestDatabase() {
  // ::text — o adapter-pg 6.19 não desserializa o tipo `name` do Postgres em $queryRaw (o 7.x desserializava)
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`SELECT current_database()::text AS name`;
  if (!name.endsWith("_test")) throw new Error(`truncateAll recusado: banco "${name}" não é de teste (crie .env.test apontando para *_test).`);
}

export async function truncateAll() {
  await assertTestDatabase();
  await db.$executeRawUnsafe(`
    TRUNCATE TABLE guide_old_slugs, guides, product_videos, partners, review_invite_optouts, product_review_invite_uses, slug_redirects, price_history, price_tiers, channel_prices, stock_reservations, inventory_movements,
      product_costs, bundle_items, product_aliases, product_offers, product_images, product_attribute_values,
      channel_order_items, channel_orders, order_items, payments, payment_transactions, shipments, orders,
      quote_items, quotes, quote_viewer_sessions, access_code_verify_marks, access_code_failures, cart_items, carts, shared_cart_cards, shared_cart_items, shared_carts, analytics_events, ai_interpretations, attention_events, attention_items, marketplace_listings, channel_fee_rules, products, brands,
      categories, sales_channels, support_attachments, support_messages, support_cases, notification_deliveries, customers, privacy_tombstones, privacy_restore_marks, coupon_subject_marks, account_deletion_requests, customer_email_changes, users, imports, import_rows, audit_logs, integrations, payments, payment_transactions, webhook_inbox, shipping_methods, shipping_rules, shipments, addresses, coupons, coupon_redemptions, promotions, promotion_items, settings, roles, permissions, role_permissions, user_roles, attributes, jobs, webhook_inbox, portfolio_media, portfolio_cases RESTART IDENTITY CASCADE`);
}

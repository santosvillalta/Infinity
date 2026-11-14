/**
 * Seed idempotente: pode rodar N vezes sem duplicar (upsert por chave natural).
 * Não sobrescreve dados editados pelo administrador em campos comerciais (preço, custo, estoque):
 *  - custos: só insere se o produto ainda não tem custo;
 *  - channel_prices: só cria se não existir;
 *  - estoque físico: NUNCA é semeado (regra: estoque externo ≠ físico).
 * Executar: pnpm db:seed  (usa DATABASE_URL, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD)
 */
import { hash } from "@node-rs/argon2";
import { assertStrongAdminPassword, isProductionRuntime } from "@/lib/runtime-guard";
import { db } from "@/lib/db";
import { env } from "@config/env";
import { roles, permissions } from "@config/roles";
import { channelsConfig } from "@config/channels";
import { storeDefaults } from "@config/store";
import { attributes, brands, categories, listings, products, PLACEHOLDER } from "./catalog";

/** Vigência mínima evidenciada: a planilha aplicou estes custos desde a 1ª venda (30/08/2026). Data real pendente (docs/01-negocio-e-dados/05-DADOS-PENDENTES.md C8, R13). */
const COST_VALID_FROM = new Date("2026-08-30T00:00:00-03:00");

async function seedRoles() {
  for (const code of permissions) await db.permission.upsert({ where: { code }, update: {}, create: { code } });
  for (const [code, perms] of Object.entries(roles)) {
    const role = await db.role.upsert({ where: { code }, update: {}, create: { code, name: code } });
    await db.rolePermission.deleteMany({ where: { roleId: role.id } });
    const permRows = await db.permission.findMany({ where: { code: { in: [...perms] } } });
    await db.rolePermission.createMany({ data: permRows.map((p) => ({ roleId: role.id, permissionId: p.id })) });
  }
}

async function seedAdmin() {
  if (!env.SEED_ADMIN_PASSWORD) {
    console.warn("SEED_ADMIN_PASSWORD vazio — administrador NÃO criado (defina no .env e rode o seed de novo).");
    return;
  }
  // Etapa 22: em produção, senha fraca/de desenvolvimento e e-mail provisório são recusados
  assertStrongAdminPassword(env.SEED_ADMIN_PASSWORD);
  if (isProductionRuntime() && /\.local$|@exemplo\.|@example\./.test(env.SEED_ADMIN_EMAIL)) throw new Error("SEED_ADMIN_EMAIL provisório em produção: use um e-mail real do administrador.");
  const passwordHash = await hash(env.SEED_ADMIN_PASSWORD, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  const admin = await db.user.upsert({
    where: { email: env.SEED_ADMIN_EMAIL },
    update: {},
    create: { email: env.SEED_ADMIN_EMAIL, name: "Administrador", passwordHash },
  });
  const role = await db.role.findUniqueOrThrow({ where: { code: "admin" } });
  await db.userRole.upsert({ where: { userId_roleId: { userId: admin.id, roleId: role.id } }, update: {}, create: { userId: admin.id, roleId: role.id } });
}

async function seedChannels() {
  const site = await db.salesChannel.upsert({ where: { code: "site" }, update: {}, create: { code: "site", name: "Site Infinity Technology", adapter: "site" } });
  const ml = await db.salesChannel.upsert({
    where: { code: "mercado_livre" }, update: {},
    create: { code: "mercado_livre", name: "Mercado Livre", adapter: "mercadolivre",
      syncPriceEnabled: channelsConfig.mercadoLivre.syncPriceEnabled, syncStockEnabled: channelsConfig.mercadoLivre.syncStockEnabled },
  });
  // Estimativa a partir das 11 linhas da planilha (tarifa/preço entre ~14% e ~18%). O valor real do canal sempre prevalece.
  const existing = await db.channelFeeRule.findFirst({ where: { channelId: ml.id } });
  if (!existing) await db.channelFeeRule.create({ data: { channelId: ml.id, name: "Estimativa tarifa ML (planilha set/2026)", feePercent: "16.000", validFrom: COST_VALID_FROM } });
  return { site, ml };
}

async function seedSettings() {
  const rows: { key: string; value: unknown; type: "string" | "number" | "boolean" | "json" | "money"; group: string; label: string }[] = [
    { key: "store.name", value: storeDefaults.name, type: "string", group: "store", label: "Nome da loja" },
    { key: "store.legal_name", value: storeDefaults.legalName, type: "string", group: "store", label: "Razão social" },
    { key: "store.cnpj", value: storeDefaults.cnpj, type: "string", group: "store", label: "CNPJ" },
    { key: "store.address", value: "[CONFIGURAR_EMPRESA]", type: "string", group: "store", label: "Endereço" },
    { key: "store.origin_zip", value: storeDefaults.originZip, type: "string", group: "shipping", label: "CEP de origem dos envios" },
    { key: "store.whatsapp_number", value: storeDefaults.whatsappNumber, type: "string", group: "whatsapp", label: "WhatsApp comercial" },
    { key: "store.email", value: storeDefaults.email, type: "string", group: "store", label: "E-mail de contato" },
    // aviso de venda/pedido de orçamento para a loja (docs/03-funcionalidades/AVISO_DE_VENDA.md): vazio = não envia
    { key: "notifications.owner_email", value: "", type: "string", group: "notifications", label: "E-mail para avisos de venda" },
    { key: "notifications.owner_quote_requests", value: true, type: "boolean", group: "notifications", label: "Avisar também novos pedidos de orçamento e manutenção" },
    { key: "notifications.owner_ml_sales", value: true, type: "boolean", group: "notifications", label: "Avisar por e-mail cada venda nova no Mercado Livre" },
    // alertas de segurança por e-mail (R-23): vazio = usa o e-mail de avisos de venda; os dois vazios = nenhum alerta
    { key: "notifications.alerts_email", value: "", type: "string", group: "notifications", label: "E-mail para alertas de segurança" },
    { key: "store.pickup_address", value: "[CONFIGURAR_RETIRADA]", type: "string", group: "shipping", label: "Endereço de retirada" },
    { key: "pickup.express.enabled", value: false, type: "boolean", group: "shipping", label: "Retirada expressa por app (Uber/99/motoboy) — ligada" },
    { key: "pickup.express.region", value: "Jabaquara", type: "string", group: "shipping", label: "Retirada expressa: região mostrada antes do pagamento" },
    { key: "pickup.express.arrival_note", value: "", type: "string", group: "shipping", label: "Retirada expressa: instruções de chegada" },
    { key: "pickup.express.closed_dates", value: "", type: "string", group: "shipping", label: "Retirada expressa: dias fechados (AAAA-MM-DD, um por linha)" },
    { key: "finance.tax_regime", value: "MEI", type: "string", group: "finance", label: "Regime tributário (da planilha; alterável)" },
    { key: "finance.tax_rate", value: 0, type: "number", group: "finance", label: "Alíquota de imposto sobre faturamento (%)" },
    { key: "finance.currency", value: "BRL", type: "string", group: "finance", label: "Moeda" },
    { key: "analytics.enabled", value: true, type: "boolean", group: "analytics", label: "Registrar eventos de navegação da loja (visualizações, carrinho, checkout) — sem dados pessoais" },
    { key: "shipping.default_lead_time_days", value: 2, type: "number", group: "shipping", label: "Prazo de despacho padrão (dias úteis) — PROVISÓRIO [CONFIGURAR_PRAZO_DESPACHO]" },
    { key: "shipping.fallback_enabled", value: true, type: "boolean", group: "shipping", label: "Usar tabela interna quando a API de frete falhar" },
    { key: "checkout.min_order_cents", value: 0, type: "money", group: "checkout", label: "Pedido mínimo" },
    { key: "checkout.allow_unquoted_shipping", value: false, type: "boolean", group: "checkout", label: "Permitir finalizar sem frete calculado (pedido com envio “a combinar”)" },
    { key: "pricing.min_margin_percent", value: 10, type: "number", group: "pricing", label: "Margem mínima para alerta (%)" },
    { key: "policies.warranty_html", value: "[CONFIGURAR_POLITICA_GARANTIA]", type: "string", group: "policies", label: "Garantia" },
    { key: "policies.returns_html", value: "[CONFIGURAR_POLITICA_TROCA]", type: "string", group: "policies", label: "Troca e devolução" },
    { key: "policies.shipping_html", value: "[CONFIGURAR_POLITICA_ENVIO]", type: "string", group: "policies", label: "Política de envio" },
    { key: "policies.privacy_html", value: "[CONFIGURAR_POLITICA_PRIVACIDADE]", type: "string", group: "policies", label: "Privacidade (LGPD)" },
    { key: "policies.terms_html", value: "[CONFIGURAR_POLITICA_TERMOS]", type: "string", group: "policies", label: "Termos de uso" },
    { key: "policies.about_html", value: "[CONFIGURAR_POLITICA_SOBRE]", type: "string", group: "policies", label: "Sobre a empresa" },
    { key: "seo.default_title", value: storeDefaults.name, type: "string", group: "seo", label: "Título padrão" },
    { key: "analytics.ga4_id", value: "", type: "string", group: "analytics", label: "Google Analytics 4" },
  ];
  for (const r of rows) {
    await db.setting.upsert({ where: { key: r.key }, update: {}, create: { key: r.key, value: r.value as never, type: r.type, group: r.group, label: r.label } });
  }
}

async function seedCatalog(mlChannelId: string) {
  const catBySlug: Record<string, string> = {};
  for (const c of categories) {
    const row = await db.category.upsert({ where: { slug: c.slug }, update: { name: c.name, sortOrder: c.sort }, create: { slug: c.slug, name: c.name, sortOrder: c.sort } });
    catBySlug[c.slug] = row.id;
  }
  const brandBySlug: Record<string, string> = {};
  for (const b of brands) {
    const row = await db.brand.upsert({ where: { slug: b.slug }, update: {}, create: { slug: b.slug, name: b.name, needsReview: b.needsReview ?? false } });
    brandBySlug[b.slug] = row.id;
  }
  for (const a of attributes) await db.attribute.upsert({ where: { slug: a.slug }, update: {}, create: a });

  const productIdBySku: Record<string, string> = {};
  const offerIdByKey: Record<string, string> = {};
  for (const p of products) {
    const row = await db.product.upsert({
      where: { sku: p.sku },
      update: { needsReview: p.needsReview ?? false },
      create: {
        sku: p.sku, name: p.name, slug: p.slug, kind: p.kind, status: "draft",
        categoryId: catBySlug[p.category], brandId: p.brand ? brandBySlug[p.brand] : null,
        descriptionHtml: PLACEHOLDER.description, needsReview: p.needsReview ?? false,
      },
    });
    productIdBySku[p.sku] = row.id;
    for (const o of p.offers) {
      const off = await db.productOffer.upsert({
        where: { productId_packQty: { productId: row.id, packQty: o.packQty } },
        update: {},
        create: { productId: row.id, label: o.label, packQty: o.packQty, isDefault: o.isDefault ?? false, needsReview: o.needsReview ?? false },
      });
      offerIdByKey[`${p.sku}:${o.packQty}`] = off.id;
    }
    for (const a of p.aliases) {
      await db.productAlias.upsert({
        where: { alias: a.alias },
        update: {},
        create: { alias: a.alias, productId: row.id, offerId: a.offerPackQty ? offerIdByKey[`${p.sku}:${a.offerPackQty}`] : null, source: a.source, status: a.status ?? "resolved", note: a.note },
      });
    }
    if (p.cost) {
      const has = await db.productCost.findFirst({ where: { productId: row.id } });
      if (!has) await db.productCost.create({ data: { productId: row.id, unitCostCents: p.cost.unitCostCents, validFrom: COST_VALID_FROM, source: "spreadsheet", note: p.cost.note } });
    }
  }

  // Anúncios ML — dados externos. external_id desconhecido (MLB…) até a importação da API → chave provisória pelo título.
  for (const l of listings) {
    const productId = l.sku ? productIdBySku[l.sku] : null;
    const offerId = l.sku && l.offerPackQty ? offerIdByKey[`${l.sku}:${l.offerPackQty}`] : (l.sku ? offerIdByKey[`${l.sku}:1`] ?? null : null);
    const externalId = `pending:${l.title}`;
    await db.marketplaceListing.upsert({
      where: { channelId_externalId: { channelId: mlChannelId, externalId } },
      update: { externalPriceCents: l.priceCents, externalPromoPriceCents: l.promoCents, externalStock: l.externalStock },
      create: {
        channelId: mlChannelId, productId, offerId, externalId, externalTitle: l.title, externalSku: l.externalSku ?? null,
        externalPriceCents: l.priceCents, externalPromoPriceCents: l.promoCents, externalStock: l.externalStock, externalStatus: "active",
        skuMismatch: l.skuMismatch ?? false, titleIncomplete: l.titleIncomplete ?? false, needsReview: l.needsReview ?? false,
        raw: { source: "prints transcritos 2026-09-17", note: l.note ?? null },
      },
    });
    // R12: preço do SITE NUNCA é copiado do ML. O preço do anúncio fica só em external_price_cents (referência no painel Preços).
  }
}

export async function runSeed() {
  await seedRoles();
  await seedAdmin();
  const { site, ml } = await seedChannels();
  await seedSettings();
  void site; await seedCatalog(ml.id);
}

if (process.argv[1] && /seed(\.ts)?$/.test(process.argv[1])) {
  runSeed()
    .then(async () => { console.log("Seed concluído."); await db.$disconnect(); })
    .catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
}

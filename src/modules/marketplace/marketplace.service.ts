/**
 * MARKETPLACE (Mercado Livre) — Etapa 20, SOMENTE LEITURA.
 * - tokens cifrados em `integrations.config_encrypted` (AES-256-GCM); nunca em log, erro ou auditoria;
 * - leitura de conta/anúncios/pedidos com paginação, rate limit, timeout e token expirado tratados;
 * - anúncios atualizam apenas `marketplace_listings` (dado externo): nada vira estoque físico,
 *   produto, alias ou preço do site;
 * - pedidos NÃO têm importador próprio: são normalizados e entregues ao pipeline da Etapa 18
 *   (prévia → confirmação → aplicação), preservando idempotência, aliases e NEEDS_REVIEW;
 * - RBAC `integrations.write`; auditoria em conexão, leitura e sincronização.
 */
import { z } from "zod";
import { db } from "@/lib/db";
import { ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { decryptJson, encryptJson } from "@/lib/crypto";
import { env } from "@config/env";
import { ChannelError, type SalesChannelReader } from "./ports/sales-channel";
import { MercadoLivreChannel, type MlTokens } from "@/integrations/marketplace/mercadolivre/mercadolivre-channel";
import { previewMercadoLivreSales, type SalesRow } from "@/modules/imports/imports.service";

const PROVIDER = "mercado_livre";

/** Estados visíveis no painel — reaproveitam o vocabulário de erro da porta. */
export type IntegrationState = "not_configured" | "not_connected" | "connected" | "token_expired" | "unauthorized" | "rate_limited" | "timeout" | "unavailable" | "invalid_response";
export type IntegrationStatus = {
  provider: string; state: IntegrationState; isEnabled: boolean;
  account: { id: string; nickname: string | null; siteId: string | null } | null;
  lastCheckedAt: Date | null; lastError: string | null;
  listingsKnown: number; ordersImported: number; listingsNeedingReview: number; lastImportAt: Date | null;
};

/** Guarda/recupera tokens cifrados. Nunca devolve segredo para fora deste módulo. */
function tokenStore() {
  return {
    async load(): Promise<MlTokens | null> {
      const row = await db.integration.findUnique({ where: { provider: PROVIDER } });
      return row?.configEncrypted ? decryptJson<MlTokens>(row.configEncrypted) : null;
    },
    async save(tokens: MlTokens) {
      await db.integration.upsert({
        where: { provider: PROVIDER },
        update: { configEncrypted: encryptJson(tokens), isEnabled: true, status: "connected", lastError: null },
        create: { provider: PROVIDER, kind: "channel", configEncrypted: encryptJson(tokens), isEnabled: true, status: "connected" },
      });
    },
  };
}

let readerOverride: SalesChannelReader | null = null;
/** Só para testes: injeta um leitor. Em produção o adapter real é construído aqui. */
export function setChannelReaderForTests(r: SalesChannelReader | null) { readerOverride = r; }
export function getChannelReader(): SalesChannelReader {
  return readerOverride ?? new MercadoLivreChannel(tokenStore());
}

function stateFromError(e: unknown): { state: IntegrationState; message: string } {
  if (e instanceof ChannelError) return { state: e.kind === "not_configured" ? "not_configured" : e.kind, message: e.message };
  return { state: "unavailable", message: "Falha inesperada ao falar com o Mercado Livre." };
}

async function recordStatus(state: IntegrationState, message: string | null) {
  await db.integration.upsert({
    where: { provider: PROVIDER },
    update: { status: state, lastError: message, lastCheckedAt: new Date() },
    create: { provider: PROVIDER, kind: "channel", status: state, lastError: message, lastCheckedAt: new Date(), isEnabled: false },
  });
}

/** Conecta a conta com os tokens obtidos no OAuth (feito fora do sistema até as credenciais existirem). */
export const connectInputSchema = z.object({ accessToken: z.string().trim().min(10), refreshToken: z.string().trim().min(10).optional().nullable(), expiresInSeconds: z.coerce.number().int().positive().optional() });
export async function connectMercadoLivre(user: SessionUser, raw: unknown) {
  requirePermission(user, "integrations.write");
  if (!env.ML_CLIENT_ID || !env.ML_CLIENT_SECRET) throw new ValidationError("Credenciais do Mercado Livre ainda não configuradas (ML_CLIENT_ID / ML_CLIENT_SECRET).", "credentials");
  if (!env.APP_ENCRYPTION_KEY) throw new ValidationError("APP_ENCRYPTION_KEY é obrigatória para guardar o token com segurança.", "encryption");
  const input = connectInputSchema.parse(raw);
  await tokenStore().save({ accessToken: input.accessToken, refreshToken: input.refreshToken ?? null,
    expiresAt: new Date(Date.now() + (input.expiresInSeconds ?? 21600) * 1000).toISOString() });
  // auditoria SEM token (nem parcial)
  await audit({ actorType: "user", actorId: user.id, action: "integration.connected", entityType: "integration", entityId: PROVIDER, after: { provider: PROVIDER, hasRefreshToken: !!input.refreshToken } });
  return { connected: true };
}

export async function disconnectMercadoLivre(user: SessionUser) {
  requirePermission(user, "integrations.write");
  await db.integration.updateMany({ where: { provider: PROVIDER }, data: { configEncrypted: null, isEnabled: false, status: "not_connected", lastError: null } });
  await audit({ actorType: "user", actorId: user.id, action: "integration.disconnected", entityType: "integration", entityId: PROVIDER });
}

/** Situação da integração para o painel: nunca lança — falha externa vira estado. */
export async function getIntegrationStatus(user: SessionUser): Promise<IntegrationStatus> {
  requirePermission(user, "integrations.write");
  const row = await db.integration.findUnique({ where: { provider: PROVIDER } });
  const channel = await db.salesChannel.findUnique({ where: { code: "mercado_livre" } });
  const [listingsKnown, listingsNeedingReview, ordersImported, ultimaImport] = await Promise.all([
    channel ? db.marketplaceListing.count({ where: { channelId: channel.id } }) : 0,
    channel ? db.marketplaceListing.count({ where: { channelId: channel.id, OR: [{ needsReview: true }, { skuMismatch: true }, { titleIncomplete: true }, { productId: null }] } }) : 0,
    channel ? db.channelOrder.count({ where: { channelId: channel.id } }) : 0,
    db.import.findFirst({ where: { kind: "ml_sales", status: "applied" }, orderBy: { appliedAt: "desc" }, select: { appliedAt: true } }),
  ]);
  const base = { provider: PROVIDER, isEnabled: row?.isEnabled ?? false, lastCheckedAt: row?.lastCheckedAt ?? null, lastError: row?.lastError ?? null,
    listingsKnown, listingsNeedingReview, ordersImported, lastImportAt: ultimaImport?.appliedAt ?? null };
  const reader = getChannelReader();
  if (!reader.isConfigured()) return { ...base, state: "not_configured", account: null };
  const tokens = await tokenStore().load();
  if (!tokens?.accessToken) return { ...base, state: "not_connected", account: null };
  try {
    const account = await reader.getAccount();
    await recordStatus("connected", null);
    return { ...base, state: "connected", account: { id: account.id, nickname: account.nickname, siteId: account.siteId }, lastCheckedAt: new Date(), lastError: null };
  } catch (e) {
    const { state, message } = stateFromError(e);
    await recordStatus(state, message);
    return { ...base, state, account: null, lastError: message, lastCheckedAt: new Date() };
  }
}

/**
 * Lê os anúncios (paginado) e atualiza SOMENTE dados externos em `marketplace_listings`.
 * Não cria produto nem alias; não altera preço do site; `available_quantity` fica como dado externo.
 * Idempotente: reexecutar atualiza o mesmo registro (`channelId + externalId`).
 */
export async function syncListings(user: SessionUser, opts: { maxPages?: number; pageSize?: number } = {}) {
  requirePermission(user, "integrations.write");
  const reader = getChannelReader();
  if (!reader.isConfigured()) throw new ChannelError("not_configured", "Mercado Livre não configurado.");
  const channel = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } });
  const pageSize = opts.pageSize ?? 50; const maxPages = opts.maxPages ?? 20;
  let offset = 0; let pages = 0; let created = 0; let updated = 0; let unlinked = 0; let partial = false; let lastError: string | null = null;

  try {
    for (; pages < maxPages; pages++) {
      const page = await reader.listListings(offset, pageSize);
      for (const l of page.items) {
        const existing = await db.marketplaceListing.findUnique({ where: { channelId_externalId: { channelId: channel.id, externalId: l.externalId } } });
        // SKU externo NÃO vira SKU canônico: só vinculamos por alias resolvido
        const alias = l.sku ? await db.productAlias.findUnique({ where: { alias: l.sku } }) : null;
        const productId = existing?.productId ?? (alias?.status === "resolved" ? alias.productId : null);
        const offerId = existing?.offerId ?? (alias?.status === "resolved" ? alias.offerId : null);
        const data = {
          externalTitle: l.title, externalSku: l.sku, externalPriceCents: l.priceCents, externalPromoPriceCents: l.promoPriceCents,
          externalStock: l.availableQuantity, externalStatus: l.status, lastSyncedAt: new Date(), lastError: null,
          needsReview: productId === null, raw: { permalink: l.permalink } as never,
        };
        if (existing) { await db.marketplaceListing.update({ where: { id: existing.id }, data }); updated += 1; }
        else { await db.marketplaceListing.create({ data: { ...data, channelId: channel.id, externalId: l.externalId, productId, offerId } }); created += 1; }
        if (productId === null) unlinked += 1;
      }
      if (page.nextOffset == null) break;
      offset = page.nextOffset;
    }
  } catch (e) {
    // resposta parcial: mantém o que já foi lido e reporta o erro, sem inventar o restante
    partial = true; const s = stateFromError(e); lastError = s.message;
    await recordStatus(s.state, s.message);
  }

  await audit({ actorType: "user", actorId: user.id, action: "integration.listings.synced", entityType: "integration", entityId: PROVIDER,
    after: { created, updated, unlinked, pages: pages + (partial ? 0 : 1), partial, lastError } });
  return { created, updated, unlinked, partial, lastError };
}

/**
 * Lê pedidos do ML e entrega ao pipeline da Etapa 18 como PRÉVIA — nada é aplicado aqui.
 * O administrador confirma em /admin/importacao, onde valem idempotência, aliases e NEEDS_REVIEW.
 */
export async function previewOrdersFromApi(user: SessionUser, since: Date, opts: { maxPages?: number; pageSize?: number } = {}) {
  requirePermission(user, "integrations.write");
  const reader = getChannelReader();
  if (!reader.isConfigured()) throw new ChannelError("not_configured", "Mercado Livre não configurado.");
  const pageSize = opts.pageSize ?? 50; const maxPages = opts.maxPages ?? 20;
  const rows: SalesRow[] = [];
  let offset = 0; let pages = 0; let partial = false; let lastError: string | null = null;

  try {
    for (; pages < maxPages; pages++) {
      const page = await reader.listOrders(since, offset, pageSize);
      for (const o of page.items) {
        const dia = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(o.orderedAt);
        o.items.forEach((item, idx) => {
          rows.push({
            date: dia,
            // o sufixo -A/-B preserva a linha dentro do mesmo pedido, como no formato histórico
            line: o.items.length > 1 ? `${o.externalOrderId}-${String.fromCharCode(65 + idx)}` : o.externalOrderId,
            sku: item.sku ?? item.externalItemId,     // sem SKU do vendedor, usa o id do anúncio: resolução fica para o alias
            qty: item.quantity, unitPrice: item.unitPriceCents / 100,
            fee: item.feeCents / 100, shipping: item.shippingCents / 100,  // pode ser negativo
          });
        });
      }
      if (page.nextOffset == null) break;
      offset = page.nextOffset;
    }
  } catch (e) {
    partial = true; const s = stateFromError(e); lastError = s.message;
    await recordStatus(s.state, s.message);
  }

  if (rows.length === 0) {
    await audit({ actorType: "user", actorId: user.id, action: "integration.orders.read", entityType: "integration", entityId: PROVIDER, after: { rows: 0, partial, lastError } });
    return { importId: null, rows: 0, partial, lastError };
  }
  const preview = await previewMercadoLivreSales(user, `mercadolivre-api-${new Date().toISOString().slice(0, 10)}`, rows);
  await audit({ actorType: "user", actorId: user.id, action: "integration.orders.read", entityType: "integration", entityId: PROVIDER,
    after: { rows: rows.length, importId: preview.importId, partial, lastError, counts: preview.counts } });
  return { importId: preview.importId, rows: rows.length, partial, lastError, counts: preview.counts };
}

/** Resumo das outras integrações para o painel (estado declarado por cada adapter, sem expor segredo). */
export async function getIntegrationsOverview(user: SessionUser) {
  requirePermission(user, "integrations.write");
  const [{ MercadoPagoGateway }, { MelhorEnvioProvider }, { ResendEmailSender }] = await Promise.all([
    import("@/integrations/payments/mercadopago/mercadopago-gateway"),
    import("@/integrations/shipping/melhorenvio/melhorenvio-provider"),
    import("@/integrations/email/resend/resend-sender"),
  ]);
  const storageConfigured = !!(env.S3_ENDPOINT && env.S3_BUCKET && env.S3_ACCESS_KEY && env.S3_SECRET_KEY && env.S3_PUBLIC_URL);
  return [
    { provider: "mercadopago", kind: "Pagamento", configured: new MercadoPagoGateway().isConfigured(), note: "PIX, cartão e boleto no checkout." },
    { provider: "melhorenvio", kind: "Frete", configured: new MelhorEnvioProvider().isConfigured(), note: "Cotação de envio; tabela interna é o reserva." },
    { provider: "resend", kind: "E-mail", configured: new ResendEmailSender().isConfigured(), note: "E-mails de pedido; sem chave, apenas registro em log." },
    { provider: "storage", kind: "Imagens", configured: storageConfigured, note: "Sem S3/R2, as imagens ficam no servidor local." },
  ];
}

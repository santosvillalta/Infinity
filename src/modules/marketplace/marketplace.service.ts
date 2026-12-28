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
import { db } from "@/lib/db";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { env } from "@config/env";
import { channelsConfig } from "@config/channels";
import { ValidationError } from "@/lib/errors";
import { isProductionRuntime } from "@/lib/runtime-env";
import { ChannelError, type SalesChannelReader } from "./ports/sales-channel";
import { MercadoLivreChannel } from "@/integrations/marketplace/mercadolivre/mercadolivre-channel";
import { FixtureMercadoLivreReader } from "@/integrations/marketplace/mercadolivre/fixture/fixture-ml";
import { previewMercadoLivreSales, type SalesRow } from "@/modules/imports/imports.service";
import { deletedProductIds } from "@/modules/products/live-product";
import { assertExpectedMercadoLivreAccount, disconnectMercadoLivreAccount, getMercadoLivreConnection, mercadoLivreRateGate, mercadoLivreTokenStore,
  mlFixtureMode, ML_PROVIDER, type MlConnectionState, type MlConnectionView } from "./ml-connection.service";

const PROVIDER = ML_PROVIDER;

/** Estados visíveis no painel — reaproveitam o vocabulário de erro da porta. */
export type IntegrationState = MlConnectionState;
export type IntegrationStatus = MlConnectionView & {
  provider: string; isEnabled: boolean;
  listingsKnown: number; ordersImported: number; listingsNeedingReview: number; lastImportAt: Date | null;
};

let legacyReadOverride: boolean | null = null;
/** Só para testes (recusado em produção): liga a leitura antiga sem mexer no interruptor do código. */
export function setMlLegacyReadForTests(v: boolean | null) {
  if (v !== null && isProductionRuntime(process.env)) throw new Error("setMlLegacyReadForTests é só para testes: recusado em produção.");
  legacyReadOverride = v;
}
/** r227 M-4 (R-171): a leitura antiga só roda com o interruptor do código ligado (desligado até o PR E1-b). */
export const mlLegacyReadEnabled = () => legacyReadOverride ?? channelsConfig.mercadoLivre.legacyReadEnabled;
function assertLegacyRead() {
  if (!mlLegacyReadEnabled()) throw new ValidationError("A leitura de anúncios e pedidos do Mercado Livre chega na próxima atualização da loja (a leitura antiga foi desligada para não ligar anúncio ao produto errado).", "ml_read");
}

let readerOverride: SalesChannelReader | null = null;
/** Só para testes: injeta um leitor. Em produção o adapter real é construído aqui (o de TESTE só com ML_CHANNEL_MODE=fixture, fora de produção). */
export function setChannelReaderForTests(r: SalesChannelReader | null) { readerOverride = r; }
export function getChannelReader(): SalesChannelReader {
  if (readerOverride) return readerOverride;
  if (mlFixtureMode()) return new FixtureMercadoLivreReader();
  return new MercadoLivreChannel(mercadoLivreTokenStore(), env.ML_CLIENT_ID, env.ML_CLIENT_SECRET, fetch, mercadoLivreRateGate());
}

function stateFromError(e: unknown): { state: IntegrationState; message: string } {
  // r228 M-1: `not_found` é problema de UM recurso — na tela da conexão vira "resposta inesperada", nunca um estado novo
  if (e instanceof ChannelError) return { state: e.kind === "not_found" ? "invalid_response" : e.kind === "not_configured" ? "not_configured" : e.kind, message: e.message };
  return { state: "unavailable", message: "Falha inesperada ao falar com o Mercado Livre." };
}

async function recordStatus(state: IntegrationState, message: string | null) {
  // "Reconectar" e "não configurado" já foram gravados por quem os descobriu (guarda dos tokens / conexão)
  if (state === "reconnect_required" || state === "not_configured") return;
  await db.integration.updateMany({ where: { provider: PROVIDER }, data: { status: state, lastError: message, lastCheckedAt: new Date() } });
}

/**
 * E1-a (R-161): NÃO existe mais "colar token". A conta só se conecta pelo OAuth com `state` + PKCE e conferência da conta
 * (`ml-connection.service.ts` — `startMercadoLivreConnect` / `finishMercadoLivreConnect`).
 */
export async function disconnectMercadoLivre(user: SessionUser) { await disconnectMercadoLivreAccount(user); }

/** Situação da integração para o painel: só o banco (§5.4 — o painel não chama o ML ao abrir); nunca lança por falha externa. */
export async function getIntegrationStatus(user: SessionUser): Promise<IntegrationStatus> {
  requirePermission(user, "integrations.write");
  const row = await db.integration.findUnique({ where: { provider: PROVIDER }, select: { isEnabled: true } });
  const channel = await db.salesChannel.findUnique({ where: { code: "mercado_livre" } });
  const [conn, listingsKnown, listingsNeedingReview, ordersImported, ultimaImport] = await Promise.all([
    getMercadoLivreConnection(user),
    channel ? db.marketplaceListing.count({ where: { channelId: channel.id } }) : 0,
    channel ? db.marketplaceListing.count({ where: { channelId: channel.id, OR: [{ needsReview: true }, { skuMismatch: true }, { titleIncomplete: true }, { productId: null }] } }) : 0,
    channel ? db.channelOrder.count({ where: { channelId: channel.id } }) : 0,
    db.import.findFirst({ where: { kind: "ml_sales", status: "applied" }, orderBy: { appliedAt: "desc" }, select: { appliedAt: true } }),
  ]);
  return { ...conn, provider: PROVIDER, isEnabled: row?.isEnabled ?? false, listingsKnown, listingsNeedingReview, ordersImported, lastImportAt: ultimaImport?.appliedAt ?? null };
}

/**
 * Lê os anúncios (paginado) e atualiza SOMENTE dados externos em `marketplace_listings`.
 * Não cria produto nem alias; não altera preço do site; `available_quantity` fica como dado externo.
 * Idempotente: reexecutar atualiza o mesmo registro (`channelId + externalId`).
 */
export async function syncListings(user: SessionUser, opts: { maxPages?: number; pageSize?: number } = {}) {
  requirePermission(user, "integrations.write");
  assertLegacyRead();
  const reader = getChannelReader();
  if (!reader.isConfigured()) throw new ChannelError("not_configured", "Mercado Livre não configurado.");
  await assertExpectedMercadoLivreAccount();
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
        let ligado = productId;
        if (existing) { await db.marketplaceListing.update({ where: { id: existing.id }, data }); updated += 1; }
        else {
          await db.$transaction(async (tx) => {
            // R-227: anúncio novo não é ligado a produto excluído
            if (productId && (await deletedProductIds(tx, [productId])).size) ligado = null;
            await tx.marketplaceListing.create({ data: { ...data, channelId: channel.id, externalId: l.externalId, productId: ligado, offerId: ligado ? offerId : null, needsReview: ligado === null } });
          });
          created += 1;
        }
        if (ligado === null) unlinked += 1;
      }
      if (page.nextOffset == null) break;
      offset = page.nextOffset;
    }
  } catch (e) {
    // resposta parcial: mantém o que já foi lido e reporta o erro, sem inventar o restante
    partial = true; const s = stateFromError(e); lastError = s.message;
    await recordStatus(s.state, s.message);
  }

  if (!partial) await recordStatus("connected", null);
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
  assertLegacyRead();
  const reader = getChannelReader();
  if (!reader.isConfigured()) throw new ChannelError("not_configured", "Mercado Livre não configurado.");
  await assertExpectedMercadoLivreAccount();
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
            ref: o.packId ?? undefined,               // R-163: a planilha numera esta venda pelo pacote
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

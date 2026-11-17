/**
 * Medição das vendas dos anúncios do Google (R-220 — docs/03-funcionalidades/MEDICAO_ANUNCIOS_GOOGLE.md), lado do SERVIDOR.
 *  - Configuração no painel (tabela `settings`, sem migration): sem código `AW-…` E rótulo válidos = DESLIGADO (nada carrega).
 *  - `purchaseConversionFor`: só LEITURA do pedido (status, data do pagamento, valores). Devolve o evento de compra só com consentimento
 *    concedido E pagamento aprovado; nunca altera pedido, pagamento ou estoque, e nunca devolve dado pessoal.
 */
import { createHmac, randomBytes } from "node:crypto";
import { z } from "zod";
import { db, type Prisma } from "@/lib/db";
import { ValidationError } from "@/lib/errors";
import { env } from "@config/env";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { updateSetting } from "@/modules/settings/settings.service";
import { ADS_PAID_STATUSES, ADS_SETTING_KEYS, PURCHASE_MAX_AGE_MS, parseConversionId, parseConversionLabel } from "./config";
import type { AdsConsent } from "./consent";

export type AdsTrackingConfig = { conversionId: string; purchaseLabel: string };
export type PurchaseConversionEvent = { conversionId: string; label: string; value: number; currency: "BRL"; transactionId: string };

/** Lê e VALIDA a configuração. Qualquer falha (banco fora do ar, valor estranho, só um dos dois) = `null` = desligado: a loja nunca cai por isso. */
export async function getAdsTrackingConfig(): Promise<AdsTrackingConfig | null> {
  try {
    const rows = await db.setting.findMany({ where: { key: { in: [ADS_SETTING_KEYS.conversionId, ADS_SETTING_KEYS.purchaseLabel] } }, select: { key: true, value: true } });
    const get = (k: string) => rows.find((r) => r.key === k)?.value;
    const conversionId = parseConversionId(get(ADS_SETTING_KEYS.conversionId)), purchaseLabel = parseConversionLabel(get(ADS_SETTING_KEYS.purchaseLabel));
    return conversionId && purchaseLabel ? { conversionId, purchaseLabel } : null;
  } catch { return null; }
}

/** Painel › Integrações: o que está gravado (só valores válidos; o resto aparece vazio). */
export async function getAdsTrackingSettings(user: SessionUser) {
  requirePermission(user, "integrations.write");
  const cfg = await getAdsTrackingConfig();
  return { conversionId: cfg?.conversionId ?? "", purchaseLabel: cfg?.purchaseLabel ?? "", enabled: !!cfg };
}

const inputSchema = z.object({ conversionId: z.string().trim().max(40).default(""), purchaseLabel: z.string().trim().max(80).default("") });
const ROWS = [
  { key: ADS_SETTING_KEYS.conversionId, label: "Anúncios do Google: código de conversão (AW-…)" },
  { key: ADS_SETTING_KEYS.purchaseLabel, label: "Anúncios do Google: rótulo da conversão de compra" },
] as const;

/**
 * Grava o código e o rótulo juntos (ou nada). Os dois vazios = DESLIGA (rollback sem deploy). Um só preenchido, ou formato errado = recusa.
 * Auditado por `updateSetting`. A 1ª gravação cria as linhas (o seed não roda em produção — mesmo padrão do teto do estoque).
 */
export async function setAdsTrackingConfig(user: SessionUser, raw: unknown) {
  requirePermission(user, "integrations.write");
  const input = inputSchema.safeParse(raw);
  if (!input.success) throw new ValidationError("Dados inválidos.", "conversionId");
  const { conversionId, purchaseLabel } = input.data;
  let values: [string, string];
  if (!conversionId && !purchaseLabel) values = ["", ""];
  else {
    const id = parseConversionId(conversionId), label = parseConversionLabel(purchaseLabel);
    if (!conversionId) throw new ValidationError("Preencha também o código de conversão (começa com AW-). Para desligar, esvazie os dois campos.", "conversionId");
    if (!id) throw new ValidationError("O código de conversão deve ser como AW-123456789 (AW- e só números). Confira no Google Ads.", "conversionId");
    if (!purchaseLabel) throw new ValidationError("Preencha também o rótulo da conversão. Para desligar, esvazie os dois campos.", "purchaseLabel");
    if (!label) throw new ValidationError("O rótulo da conversão tem só letras, números, - e _ (sem espaços nem barras). Copie exatamente do Google Ads.", "purchaseLabel");
    values = [id, label];
  }
  await db.$transaction(async (tx: Prisma.TransactionClient) => {
    for (const [i, row] of ROWS.entries()) {
      await tx.setting.upsert({ where: { key: row.key }, update: {}, create: { key: row.key, value: "", type: "string", group: "ads", label: row.label } });
      const atual = (await tx.setting.findUnique({ where: { key: row.key } }))?.value;
      if (atual !== values[i]) await updateSetting(user, row.key, values[i], tx);
    }
  });
  return { enabled: !!(values[0] && values[1]) };
}

/** Segredo do servidor (produção exige AUTH_SECRET ou APP_ENCRYPTION_KEY; em desenvolvimento sem eles, uma chave do processo). Lido aqui de propósito, sem passar pelo módulo de permissão de pedido (guarda R-71): esta chave não assina permissão nenhuma, só embaralha o código da venda. */
let processKey: string | null = null;
const secret = () => env.AUTH_SECRET ?? env.APP_ENCRYPTION_KEY ?? (processKey ??= randomBytes(32).toString("hex"));

/**
 * Identificador da venda que vai ao Google: HMAC do id do pedido com o segredo do servidor. Não é reversível, não é enumerável, não é o
 * id nem o número do pedido e não é dado pessoal. Estável (o Google deduplica por ele). Trocar o segredo do servidor muda os códigos
 * (efeito: no máximo uma contagem repetida de pedido recente aberto de novo — aceito, ver doc §3).
 */
export function transactionIdFor(orderId: string): string {
  return createHmac("sha256", secret()).update(`purchase-conversion:v1:${orderId}`).digest("hex").slice(0, 32);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * O evento de compra deste pedido, ou `null`. Só devolve algo quando TODAS valem: medição ligada, consentimento concedido, pedido do site
 * com status de pagamento aprovado (`paid`/`preparing`/`shipped`/`delivered`), data do pagamento nos últimos 7 dias e valor > 0.
 * Aguardando pagamento — inclusive cobrança pendente ou desconhecida —, cancelado e estornado NUNCA medem. O chamador (página do pedido)
 * já provou o acesso ao pedido. Valor = produtos − desconto do cupom (sem frete).
 */
export async function purchaseConversionFor(orderId: string, consent: AdsConsent, now: Date = new Date()): Promise<PurchaseConversionEvent | null> {
  if (consent !== "granted" || !UUID.test(orderId)) return null;
  const cfg = await getAdsTrackingConfig();
  if (!cfg) return null;
  const o = await db.order.findUnique({ where: { id: orderId }, select: { status: true, paidAt: true, subtotalCents: true, discountCents: true, channel: { select: { code: true } } } });
  if (!o || o.channel.code !== "site") return null;
  if (!(ADS_PAID_STATUSES as readonly string[]).includes(o.status) || !o.paidAt) return null;
  const age = now.getTime() - o.paidAt.getTime();
  if (age > PURCHASE_MAX_AGE_MS) return null;
  const cents = o.subtotalCents - o.discountCents;
  if (!Number.isInteger(cents) || cents <= 0) return null;
  return { conversionId: cfg.conversionId, label: cfg.purchaseLabel, value: cents / 100, currency: "BRL", transactionId: transactionIdFor(orderId) };
}

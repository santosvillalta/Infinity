/**
 * Administração comercial do frete (Etapa 23B). Tudo continua nas MESMAS fontes da Etapa 13:
 * settings `store.origin_zip`/`store.pickup_address` e `shipping_methods.config` da tabela própria.
 * O "Testar frete" chama o MESMO `quoteShipping` do checkout — nada de cotação paralela.
 */
import { z } from "zod";
import { db, type Prisma } from "@/lib/db";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { updateSetting, getSetting } from "@/modules/settings/settings.service";
import { clearShippingCache, getOriginZip, quoteShipping } from "./shipping.service";
import { env } from "@config/env";
import { FREE_SHIPPING_CAP_DEFAULT_CENTS, FREE_SHIPPING_CAP_KEY, FREE_SHIPPING_CAP_MAX_CENTS, FREE_SHIPPING_MODE_DEFAULT, FREE_SHIPPING_MODE_KEY, getFreeShippingPolicy } from "./free-shipping";
import { offerPackage, productHasShippingData } from "./offer-package";

export type TableRule = { zipFrom: string; zipTo: string; maxWeightGrams: number; priceCents: number; etaDays?: number | null };
type TableConfig = { rules?: TableRule[]; freeAboveCents?: number | null };

const onlyDigits = (v: string) => v.replace(/\D/g, "");
const zip8 = z.string().transform(onlyDigits).refine((v) => v.length === 8, "CEP deve ter 8 dígitos.");

async function tableMethod() { return db.shippingMethod.findFirst({ where: { provider: "internal_table" } }); }

export async function getShippingSettings(user: SessionUser) {
  requirePermission(user, "settings.write");
  const [origin, pickupRaw, method, dispatchRaw, freeShipping] = await Promise.all([getOriginZip(), getSetting<string>("store.pickup_address", ""), tableMethod(), getSetting<unknown>("shipping.default_lead_time_days", null), getFreeShippingPolicy()]);
  const { mode: freeShippingMode, ...freeShippingPolicy } = freeShipping;      // a política do R-190 segue com os mesmos 2 campos; a escolha vai ao lado
  const cfg = (method?.config as TableConfig | null) ?? {};
  // R-216: sem as medidas da unidade E com alguma opção à venda sem o próprio pacote (`productHasShippingData`)
  const semMedidas = (await db.product.findMany({ where: { status: "active", deletedAt: null, OR: [{ weightGrams: null }, { heightMm: null }, { widthMm: null }, { lengthMm: null }] },
    select: { id: true, sku: true, name: true, weightGrams: true, heightMm: true, widthMm: true, lengthMm: true,
      offers: { where: { isActive: true }, select: { packageWeightGrams: true, packageHeightMm: true, packageWidthMm: true, packageLengthMm: true } } } }))
    .filter((p) => !productHasShippingData(p, p.offers)).map((p) => ({ id: p.id, sku: p.sku, name: p.name }));
  return {
    originZip: origin,
    pickupAddress: pickupRaw && !pickupRaw.startsWith("[CONFIGURAR") ? pickupRaw : "",
    table: { exists: !!method, isActive: method?.isActive ?? false, displayName: method?.displayName ?? "Envio padrão",
      rules: [...(cfg.rules ?? [])].sort((a, b) => a.zipFrom.localeCompare(b.zipFrom) || a.maxWeightGrams - b.maxWeightGrams) },
    /** R-190: frete grátis com teto — vale para todas as opções cotadas (Melhor Envio e tabela) */
    freeShipping: freeShippingPolicy,
    /** onde a loja ajuda: "all" (em todas as entregas) ou "cheapest" (pela mais barata); sem escolha gravada = "all" */
    freeShippingMode: freeShippingMode ?? FREE_SHIPPING_MODE_DEFAULT,
    melhorEnvio: env.ME_CLIENT_SECRET ? (env.ME_SANDBOX ? "sandbox" : "producao") : "nao_configurado",
    activeProductsWithoutDimensions: semMedidas,
    /** prazo de despacho padrão (dias úteis; 0 = mesmo dia); valor fora do formato → null (o campo aparece vazio) */
    defaultDispatchDays: typeof dispatchRaw === "number" && Number.isInteger(dispatchRaw) && dispatchRaw >= 0 ? dispatchRaw : null,
  };
}

export async function setOriginAndPickup(user: SessionUser, raw: unknown) {
  requirePermission(user, "settings.write");
  const i = z.object({ originZip: z.string().optional().default(""), pickupAddress: z.string().trim().max(300).optional().default("") }).parse(raw);
  const zip = onlyDigits(i.originZip);
  if (zip && zip.length !== 8) throw new ValidationError("CEP de origem deve ter 8 dígitos.", "originZip");
  await updateSetting(user, "store.origin_zip", zip ? `${zip.slice(0, 5)}-${zip.slice(5)}` : "[CONFIGURAR_CEP_ORIGEM]");
  await updateSetting(user, "store.pickup_address", i.pickupAddress || "[CONFIGURAR_RETIRADA]");
  clearShippingCache();
}

/**
 * Prazo de despacho PADRÃO da loja, em dias úteis depois do pagamento (pedido do dono, 31/10/2026; docs/03-funcionalidades/PRAZO_DESPACHO_PAINEL.md).
 * Vale para todo produto sem prazo próprio (o do produto, em Produtos → Frete e medidas, continua para itens sob encomenda) — a página do
 * produto, o checkout e os e-mails leem o mesmo setting. 0 = despacha no mesmo dia: nenhum prazo de despacho é somado ao da transportadora.
 * Grava com `updateSetting` (auditoria `setting.updated` com antes e depois).
 */
export async function setDefaultDispatchDays(user: SessionUser, raw: unknown) {
  requirePermission(user, "settings.write");
  // B4 da revisão do #197: mensagem para o dono, sem o nome técnico do campo na frente
  const txt = String((raw as { days?: unknown } | null)?.days ?? "").trim();
  if (!/^\d{1,2}$/.test(txt)) throw new ValidationError("Informe um número inteiro de dias úteis (0 = no mesmo dia).", "days");
  const days = Number(txt);
  if (days > 60) throw new ValidationError("Use no máximo 60 dias úteis.", "days");
  await updateSetting(user, "shipping.default_lead_time_days", days);
  // B3: o rótulo do seed marcava pendência ("PROVISÓRIO [CONFIGURAR_…]"); depois que o dono define, deixa de ser provisório
  await db.setting.updateMany({ where: { key: "shipping.default_lead_time_days", label: { contains: "[CONFIGURAR" } }, data: { label: "Prazo de despacho padrão (dias úteis)" } });
}

async function saveTable(user: SessionUser, change: (cfg: TableConfig, method: { displayName: string; isActive: boolean }) => { cfg: TableConfig; displayName?: string; isActive?: boolean }, action: string, tx: Prisma.TransactionClient | typeof db = db) {
  const before = await tx.shippingMethod.findFirst({ where: { provider: "internal_table" } });
  const cur = { cfg: (before?.config as TableConfig | null) ?? { rules: [] }, displayName: before?.displayName ?? "Envio padrão", isActive: before?.isActive ?? true };
  const next = change(structuredClone(cur.cfg), { displayName: cur.displayName, isActive: cur.isActive });
  const data = { config: next.cfg as never, displayName: next.displayName ?? cur.displayName, isActive: next.isActive ?? cur.isActive };
  const saved = before
    ? await tx.shippingMethod.update({ where: { id: before.id }, data })
    : await tx.shippingMethod.create({ data: { provider: "internal_table", serviceCode: "table", ...data } });
  await audit({ actorType: "user", actorId: user.id, action, entityType: "shipping_method", entityId: saved.id, before: before?.config ?? null, after: next.cfg }, tx === db ? undefined : tx as Prisma.TransactionClient);
  clearShippingCache();
}

export const ruleSchema = z.object({
  zipFrom: zip8, zipTo: zip8,
  maxWeightKg: z.coerce.number().positive("Informe o peso máximo em kg.").max(1000),
  priceCents: z.coerce.number().int().min(0, "Preço não pode ser negativo."),
  etaDays: z.coerce.number().int().min(0).max(120).optional().nullable(),
});

export async function addTableRule(user: SessionUser, raw: unknown) {
  requirePermission(user, "settings.write");
  const r = ruleSchema.parse(raw);
  if (r.zipFrom > r.zipTo) throw new ValidationError("O CEP inicial deve ser menor ou igual ao final.", "zipFrom");
  const rule: TableRule = { zipFrom: r.zipFrom, zipTo: r.zipTo, maxWeightGrams: Math.round(r.maxWeightKg * 1000), priceCents: r.priceCents, etaDays: r.etaDays ?? null };
  await saveTable(user, (cfg) => {
    const rules = cfg.rules ?? [];
    if (rules.some((x) => x.zipFrom === rule.zipFrom && x.zipTo === rule.zipTo && x.maxWeightGrams === rule.maxWeightGrams)) throw new ValidationError("Já existe uma faixa com esses CEPs e peso — remova-a antes de cadastrar outro valor.", "zipFrom");
    return { cfg: { ...cfg, rules: [...rules, rule] } };
  }, "shipping.table.rule_added");
}

export async function removeTableRule(user: SessionUser, index: number) {
  requirePermission(user, "settings.write");
  const s = await getShippingSettings(user);
  const target = s.table.rules[index];
  if (!target) throw new NotFoundError("Faixa de frete");
  await saveTable(user, (cfg) => ({ cfg: { ...cfg, rules: (cfg.rules ?? []).filter((x) => !(x.zipFrom === target.zipFrom && x.zipTo === target.zipTo && x.maxWeightGrams === target.maxWeightGrams && x.priceCents === target.priceCents)) } }), "shipping.table.rule_removed");
}

/** Nome mostrado ao cliente e "usar no checkout" da tabela própria. O frete grátis saiu daqui (R-190: `setFreeShipping`, para todas as opções). */
export async function setTableOptions(user: SessionUser, raw: unknown) {
  requirePermission(user, "settings.write");
  const i = z.object({ displayName: z.string().trim().min(2, "Dê um nome para o envio.").max(60), isActive: z.coerce.boolean() }).parse(raw);
  await saveTable(user, (cfg) => ({ cfg, displayName: i.displayName, isActive: i.isActive }), "shipping.table.options");
}

const freeShippingSchema = z.object({
  freeAboveCents: z.number({ message: "Valor inválido." }).int().min(1, "Use um valor maior que zero, ou deixe vazio (sem frete grátis).").max(100_000_000).nullable(),
  /** ausente (formulário aberto antes da atualização) = não mexe na escolha gravada; presente e fora das duas opções = recusa */
  mode: z.enum(["cheapest", "all"], { message: "Escolha onde a loja ajuda: pela entrega mais barata ou em todas as entregas." }).optional(),
  capCents: z.number({ message: "Informe quanto a loja paga do frete." }).int("Use reais e centavos.").min(0, "Use 0 ou mais.").max(FREE_SHIPPING_CAP_MAX_CENTS, `No máximo R$ ${FREE_SHIPPING_CAP_MAX_CENTS / 100},00.`),
});
/**
 * R-190 (docs/03-funcionalidades/R-190_FRETE_GRATIS_ATE_TETO.md): frete grátis a partir de um valor, com TETO — a loja paga até `capCents` do frete
 * cotado de cada opção; acima disso o cliente paga a diferença. Vale para o Melhor Envio e a tabela. Teto 0 = a loja não paga nada.
 * O teto vai na setting (a 1ª gravação cria a linha, que a produção não tem); o "a partir de" fica onde sempre esteve (config da tabela).
 * A escolha "onde a loja ajuda" (`mode`: "cheapest" pela entrega mais barata | "all" em todas; docs/03-funcionalidades/FRETE_GRATIS_MAIS_BARATA.md) vai
 * na mesma transação, com o mesmo histórico; sem `mode` a escolha gravada fica como está.
 * Os dois gravam com auditoria (`setting.updated` e `shipping.free_shipping`), numa transação só (B-1 da revisão do #208): ou valem os dois
 * valores novos, ou nenhum.
 */
export async function setFreeShipping(user: SessionUser, raw: unknown) {
  requirePermission(user, "settings.write");
  const parsed = freeShippingSchema.safeParse(raw);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? "Valor inválido.", String(parsed.error.issues[0]?.path[0] ?? "capCents"));
  const i = parsed.data;
  await db.$transaction(async (tx) => {
    await tx.setting.upsert({ where: { key: FREE_SHIPPING_CAP_KEY }, update: {}, create: { key: FREE_SHIPPING_CAP_KEY, value: FREE_SHIPPING_CAP_DEFAULT_CENTS, type: "money", group: "shipping", label: "Frete grátis: a loja paga até" } });
    await updateSetting(user, FREE_SHIPPING_CAP_KEY, i.capCents, tx);
    if (i.mode !== undefined) {
      await tx.setting.upsert({ where: { key: FREE_SHIPPING_MODE_KEY }, update: {}, create: { key: FREE_SHIPPING_MODE_KEY, value: FREE_SHIPPING_MODE_DEFAULT, type: "string", group: "shipping", label: "Frete grátis: onde a loja ajuda" } });
      await updateSetting(user, FREE_SHIPPING_MODE_KEY, i.mode, tx);
    }
    await saveTable(user, (cfg) => ({ cfg: { ...cfg, freeAboveCents: i.freeAboveCents } }), "shipping.free_shipping", tx);
  });
}

/**
 * Simula a cotação que o CHECKOUT faria, com o mesmo cotador. Pacote definido por um produto real
 * (usa suas medidas × embalagem) ou por peso/medidas informados. Sem opção → diz isso; nunca "grátis".
 */
export const testSchema = z.object({
  destinationZip: zip8,
  offerId: z.string().uuid().optional().nullable(),
  quantity: z.coerce.number().int().min(1).max(1000).default(1),
  weightKg: z.coerce.number().positive().max(1000).optional().nullable(),
  heightCm: z.coerce.number().positive().max(300).optional().nullable(),
  widthCm: z.coerce.number().positive().max(300).optional().nullable(),
  lengthCm: z.coerce.number().positive().max(300).optional().nullable(),
  subtotalCents: z.coerce.number().int().min(0).default(0),
});
export async function testShippingQuote(user: SessionUser, raw: unknown) {
  requirePermission(user, "settings.write");
  const i = testSchema.parse(raw);
  let pkg;
  if (i.offerId) {
    const offer = await db.productOffer.findUnique({ where: { id: i.offerId }, include: { product: true } });
    if (!offer) throw new NotFoundError("Produto");
    const v = offerPackage(offer);                                         // R-216: a mesma regra do carrinho
    if (!v) throw new ValidationError(`"${offer.product.name}" não tem peso e medidas cadastrados — sem isso não há cotação.`, "offerId");
    pkg = { weightGrams: v.weightGrams, heightMm: v.heightMm, widthMm: v.widthMm, lengthMm: v.lengthMm, quantity: i.quantity, unitPriceCents: 0 };
  } else {
    if (!i.weightKg || !i.heightCm || !i.widthCm || !i.lengthCm) throw new ValidationError("Escolha um produto ou informe peso e as três medidas do pacote.", "weightKg");
    pkg = { weightGrams: Math.round(i.weightKg * 1000), heightMm: Math.round(i.heightCm * 10), widthMm: Math.round(i.widthCm * 10), lengthMm: Math.round(i.lengthCm * 10), quantity: i.quantity, unitPriceCents: 0 };
  }
  clearShippingCache(); // o teste deve refletir a configuração que acabou de ser salva
  const r = await quoteShipping(i.destinationZip, [pkg], i.subtotalCents);
  return { options: r.options, unavailableReason: r.options.length ? null : (r.unavailableReason ?? "Nenhuma opção de entrega disponível para este CEP."), usedFallback: r.usedFallback };
}

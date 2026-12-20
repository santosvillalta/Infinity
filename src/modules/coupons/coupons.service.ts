/** Cupons: nível de PEDIDO (R11). Validação no servidor; desconto calculado sobre o subtotal já resolvido. */
import { db, Prisma } from "@/lib/db";
import { percentOf } from "@/lib/money";
import { couponSubjectHash } from "@/modules/customers/customer-auth.service";
import { checkoutConfig } from "@config/checkout";

export type CouponResult = { valid: true; code: string; type: "percent" | "fixed" | "free_shipping"; discountCents: number; freeShipping: boolean } | { valid: false; reason: string };

/**
 * Usos do cupom por este cliente: os pedidos dele + as marcas (LGPD, PR-L2, G-19/D-10) que um cadastro anonimizado com o MESMO e-mail
 * deixou — sem isso, excluir a conta zerava o limite (cupom de primeira compra reusado). A marca é o HMAC do e-mail, com prazo.
 */
async function usesByCustomer(client: Client, couponId: string, customerId: string, at: Date) {
  const [own, me] = await Promise.all([client.couponRedemption.count({ where: { couponId, customerId } }), client.customer.findUnique({ where: { id: customerId }, select: { email: true } })]);
  if (!me) return own;
  const marks = await client.couponSubjectMark.aggregate({ where: { couponId, subjectHash: couponSubjectHash(me.email), expiresAt: { gt: at } }, _sum: { uses: true } });
  return own + (marks._sum.uses ?? 0);
}

type Client = Prisma.TransactionClient | typeof db;

/** Pedido que já foi pago (o desconto foi de fato concedido). */
export const PAID_ORDER_STATUSES = ["paid", "preparing", "shipped", "delivered"] as const;

/**
 * R-213 (docs/03-funcionalidades/CUPONS_PAINEL.md §3): o uso ocupa a vaga do limite TOTAL só se o pedido foi pago ou ainda segura
 * estoque — reserva `active` (a mesma régua do estoque: o job só a libera depois do TTL e do teto da cobrança desconhecida, R-37)
 * ou criado há menos do TTL (pedido sem reserva). Cancelado, estornado ou não pago com a reserva liberada devolve a vaga: um robô
 * sem conta não esgota mais o cupom com pedidos que não paga. Na dúvida conta (lado seguro).
 */
export function heldUseWhere(couponId: string, at: Date): Prisma.CouponRedemptionWhereInput {
  const ttlCutoff = new Date(at.getTime() - checkoutConfig.reservationTtlMinutes * 60_000);
  return { couponId, order: { OR: [{ status: { in: [...PAID_ORDER_STATUSES] } },
    { status: "awaiting_payment", OR: [{ createdAt: { gt: ttlCutoff } }, { reservations: { some: { status: "active" } } }] }] } };
}
async function heldUses(client: Client, couponId: string, at: Date) { return client.couponRedemption.count({ where: heldUseWhere(couponId, at) }); }

/** R-146: sem sessão não há como saber QUEM usa — e procurar pelo e-mail digitado diria a qualquer um se aquele e-mail já comprou. */
export const COUPON_NEEDS_ACCOUNT = "Este cupom é só para clientes com conta. Entre na sua conta para usar.";
/** R-149: a mesma frase para cupom que não existe ou não serve mais (sem oráculo de existência). */
export const COUPON_UNAVAILABLE = "Cupom inválido ou indisponível.";

/**
 * R-147: trava o cupom na transação do pedido. Os usos são contados DEPOIS, pela mesma transação (READ COMMITTED: cada
 * consulta vê o que o pedido anterior confirmou) — dois checkouts no último uso ficam em série. Ordem: produtos → cupom.
 * `NO KEY UPDATE` basta (a chave do cupom não muda): dois pedidos se excluem, e a checagem de chave estrangeira de quem grava
 * uma linha apontando para o cupom (`KEY SHARE`) não espera à toa.
 */
export async function lockCoupon(tx: Prisma.TransactionClient, code: string) {
  await tx.$queryRaw`SELECT id FROM coupons WHERE code = ${code.trim().toUpperCase()} FOR NO KEY UPDATE`;
}

/**
 * `customerId` = quem está NA SESSÃO (R-146) — nunca o cliente guardado no carrinho nem o achado pelo e-mail. `client`: a
 * transação do pedido, depois de `lockCoupon` (R-147); fora do pedido (carrinho, revisão) é só uma prévia.
 */
/**
 * `opts.partnerId` (Arq 51, docs/03-funcionalidades/LINK_PARCEIRO.md): o cupom de um PARCEIRO só vale chamado com o id daquele parceiro
 * (o cookie do link, conferido por `resolveOrderDiscount`). Digitado no carrinho — ou com outro parceiro — é "indisponível", com a MESMA
 * frase do R-149 (sem oráculo de que o código existe).
 */
export async function validateCoupon(code: string, subtotalCents: number, customerId: string | null, at = new Date(), client: Client = db, opts: { partnerId?: string } = {}): Promise<CouponResult> {
  const c = await client.coupon.findUnique({ where: { code: code.trim().toUpperCase() }, include: { partner: { select: { id: true } } } });
  // R-149: o que não serve a ninguém (não existe, desligado, ainda não começou, vencido, esgotado) tem UMA frase — senão um robô
  // separa "não existe" de "existe mas acabou". As explicações abaixo só aparecem para cupom que VALE (e que aplicar já revelaria).
  if (!c || !c.isActive) return { valid: false, reason: COUPON_UNAVAILABLE };
  if ((c.partner?.id ?? null) !== (opts.partnerId ?? null)) return { valid: false, reason: COUPON_UNAVAILABLE };
  if (c.startsAt && c.startsAt > at) return { valid: false, reason: COUPON_UNAVAILABLE };
  if (c.endsAt && c.endsAt <= at) return { valid: false, reason: COUPON_UNAVAILABLE };
  if (c.maxUses != null && (await heldUses(client, c.id, at)) >= c.maxUses) return { valid: false, reason: COUPON_UNAVAILABLE };
  if (subtotalCents < c.minSubtotalCents) return { valid: false, reason: `Cupom válido a partir de R$ ${(c.minSubtotalCents / 100).toFixed(2)}` };
  if (c.maxUsesPerCustomer != null && !customerId) return { valid: false, reason: COUPON_NEEDS_ACCOUNT };
  if (c.maxUsesPerCustomer != null && customerId && (await usesByCustomer(client, c.id, customerId, at)) >= c.maxUsesPerCustomer) return { valid: false, reason: "Você já usou este cupom" };
  const discountCents = c.type === "percent" ? percentOf(subtotalCents, c.value) : c.type === "fixed" ? Math.min(c.value, subtotalCents) : 0;
  return { valid: true, code: c.code, type: c.type, discountCents, freeShipping: c.type === "free_shipping" };
}

/** Parceiro do cookie já conferido (assinatura + validade): o que o motor precisa para aplicar o cupom DELE. */
export type PartnerCouponRef = { id: string; couponCode: string };
export type AppliedDiscount = { code: string; type: "percent" | "fixed" | "free_shipping";
  discountCents: number; freeShipping: boolean; partner: boolean };
/** A entrega escolhida (já recotada), para saber quanto um cupom de frete grátis economiza. `priceCents`: o que o cliente pagaria. */
export type ShippingFact = { priceStatus: "quoted" | "free" | "not_quoted"; priceCents: number };
export type NoEffectReason = "not_quoted" | "already_free";
/** R-148: o frete grátis do cupom só zera frete COTADO. Nos outros casos ele não muda nada — e este é o motivo (null = muda). */
export const freeShippingNoEffect = (s: Pick<ShippingFact, "priceStatus">): NoEffectReason | null => (s.priceStatus === "quoted" ? null : s.priceStatus === "not_quoted" ? "not_quoted" : "already_free");

/** O cupom digitado valia, mas o do parceiro economiza mais (ou o mesmo: `tie`). `savingsCents`: quanto o digitado daria. */
export type OutweighedCoupon = { code: string; savingsCents: number; tie: boolean; freeShipping: boolean };

/**
 * QUAL desconto vale no pedido (Arq 51) — a ÚNICA regra, usada pelo carrinho, pela revisão e pelo pedido. Um desconto por pedido, sem somar:
 * o MAIOR entre o cupom DIGITADO e o do PARCEIRO do cookie (decisão do dono, 20/12/2026 — LINK_PARCEIRO.md §13), em centavos que o cliente
 * de fato economiza: o desconto nos produtos ou, no frete grátis, o frete cotado que seria zerado. Empate = parceiro, para não gastar o
 * cupom do cliente. Quem perde volta em `typedOutweighed` e não gasta uso. Digitado inválido → o do parceiro. Sem parceiro, nada muda.
 * Frete grátis sem frete a zerar (grátis, "a combinar" ou cotado a R$ 0,00 — r250 M-2, r250-b N-1) não compete: `typedNoEffect` traz o
 * motivo. Quem sabe a entrega informa `shipping` (revisão e pedido, a MESMA opção recotada); sem ela (carrinho) o digitado segue aplicado e
 * `dependsOnShipping` avisa a tela para não prometer.
 * `partnerActive`: o cupom do parceiro vale agora (ativo, existe) — decide a marca de origem no pedido, mesmo quando o digitado vence.
 * `lock` (só dentro da transação do pedido, depois de travar os produtos — R-147): trava os cupons envolvidos (digitado e do parceiro) em
 * ORDEM FIXA, pelo código — duas transações nunca travam os mesmos dois cupons em ordem inversa (autorrevisão Arq 51: digitar o código
 * interno de OUTRO parceiro tendo o cookie de um parceiro não vale como desconto, mas trava aquela linha).
 */
export async function resolveOrderDiscount(i: { typedCode: string | null; partner: PartnerCouponRef | null; subtotalCents: number; customerId: string | null; at?: Date; client?: Client; lock?: boolean; shipping?: ShippingFact | null }) {
  const at = i.at ?? new Date(); const client = i.client ?? db;
  if (i.lock) {
    const tx = client as Prisma.TransactionClient;
    const codes = [...new Set([i.typedCode, i.partner?.couponCode].filter((x): x is string => !!x).map((x) => x.trim().toUpperCase()))].sort();
    for (const code of codes) await lockCoupon(tx, code);
  }
  let typed: AppliedDiscount | null = null; let typedProblem: string | null = null;
  if (i.typedCode) {
    const r = await validateCoupon(i.typedCode, i.subtotalCents, i.customerId, at, client);
    if (r.valid) typed = { code: r.code, type: r.type, discountCents: r.discountCents, freeShipping: r.freeShipping, partner: false };
    else typedProblem = r.reason;
  }
  let applied = typed; let partnerActive = false; let dependsOnShipping = false;
  let typedNoEffect: { code: string; reason: NoEffectReason } | null = null; let typedOutweighed: OutweighedCoupon | null = null;
  if (i.partner) {
    const r = await validateCoupon(i.partner.couponCode, i.subtotalCents, i.customerId, at, client, { partnerId: i.partner.id });
    partnerActive = r.valid;
    if (r.valid) {
      const mine: AppliedDiscount = { code: r.code, type: r.type, discountCents: r.discountCents, freeShipping: r.freeShipping, partner: true };
      if (!typed) applied = mine;
      else if (typed.freeShipping && !i.shipping) dependsOnShipping = true;
      else {
        const reason = typed.freeShipping ? freeShippingNoEffect(i.shipping!) ?? (i.shipping!.priceCents <= 0 ? "already_free" as const : null) : null;
        const savingsCents = typed.freeShipping ? i.shipping!.priceCents : typed.discountCents;
        if (reason) { applied = mine; typedNoEffect = { code: typed.code, reason }; }
        else if (savingsCents <= mine.discountCents) { applied = mine; typedOutweighed = { code: typed.code, savingsCents, tie: savingsCents === mine.discountCents, freeShipping: typed.freeShipping }; }
      }
    }
  }
  return { applied, typedProblem, partnerActive, typedNoEffect, typedOutweighed, dependsOnShipping };
}

// Criar, editar, pausar e reativar: SÓ por `coupons-admin.service.ts` (tetos, foto, auditoria; revisão r221, M-1). Os testes do
// checkout que precisam de cupom fora dos tetos usam `tests/db/helpers/coupons.ts`.

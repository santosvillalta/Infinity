"use server";
import { revalidatePath } from "next/cache";
import { runAdminAction, formToObject } from "@/lib/admin-action";
import { requireStepUp } from "@/modules/auth/step-up";
import { backWith } from "@/lib/admin-feedback";
import { fromDecimal } from "@/lib/money";
import { STALE_WEIGHT_FORM, unitWeightGramsFromGrams } from "@/modules/products/weight-input";
import * as S from "@/modules/shipping/shipping-admin.service";
import { setPickupExpressConfig } from "@/modules/pickup-express";
import type { ShippingOption } from "@/modules/shipping/ports/shipping-provider";

const done = (r: { error?: string }, ok: string, hash = "") => { revalidatePath("/admin/frete"); backWith(`/admin/frete${hash}`, r, ok); };

export async function saveOriginAction(fd: FormData) {
  // revisão do #69 (P-11): endereço de retirada é golpe em nome da loja se trocado por sessão roubada
  const r = await runAdminAction(async (u) => { await requireStepUp(u, fd, "shipping.origin"); const { stepUpCode: _c, ...data } = formToObject(fd); void _c; await S.setOriginAndPickup(u, data); });
  done(r, "Origem e retirada salvas.");
}
/** Retirada expressa (plano §4.4): liga/desliga muda o que a loja promete; pede o código, como o resto do frete. */
export async function savePickupExpressAction(fd: FormData) {
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "shipping.pickup_express");
    await setPickupExpressConfig(u, { enabled: fd.get("enabled") === "on", arrivalNote: String(fd.get("arrivalNote") ?? ""), closedDates: String(fd.get("closedDates") ?? ""), region: String(fd.get("region") ?? "") });
  });
  done(r, "Retirada expressa salva.", "#retirada-expressa");
}
/** Prazo de despacho padrão (pedido do dono, 31/10): muda o prazo PROMETIDO ao cliente (CDC) — pede o código, como o resto do frete. */
export async function saveDispatchDaysAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await requireStepUp(u, fd, "shipping.dispatch_days"); await S.setDefaultDispatchDays(u, { days: fd.get("days") ?? "" }); });
  done(r, "Prazo de despacho salvo.", "#despacho");
}
export async function addRuleAction(fd: FormData) {
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "shipping.table");                    // revisão do #69 (P-2): frete muda o que o cliente paga
    const price = String(fd.get("price") ?? "").trim();
    if (!price) return { error: "Informe o valor do frete para esta faixa (use 0 somente se for grátis de propósito)." };
    await S.addTableRule(u, { zipFrom: fd.get("zipFrom"), zipTo: fd.get("zipTo"), maxWeightKg: String(fd.get("maxWeightKg") ?? "").replace(",", "."), priceCents: fromDecimal(price), etaDays: fd.get("etaDays") || null });
  });
  done(r, "Faixa de frete adicionada.", "#tabela");
}
export async function removeRuleAction(fd: FormData) {
  const r = await runAdminAction(async (u) => { await requireStepUp(u, fd, "shipping.table"); await S.removeTableRule(u, Number(fd.get("index"))); });
  done(r, "Faixa removida.", "#tabela");
}
export async function saveTableOptionsAction(fd: FormData) {
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "shipping.table");
    await S.setTableOptions(u, { displayName: fd.get("displayName"), isActive: fd.get("isActive") === "on" });
  });
  done(r, "Opções da tabela salvas.", "#tabela");
}
/** R-190: frete grátis com teto (decisão do dono, 01/11) — a loja paga até o teto do frete cotado; muda o que o cliente paga, pede o código. */
export async function saveFreeShippingAction(fd: FormData) {
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "shipping.free_above");
    const free = String(fd.get("freeAbove") ?? "").trim();
    const cap = String(fd.get("cap") ?? "").trim();
    if (!cap) return { error: "Informe quanto a loja paga do frete (0 = a loja não paga nada)." };
    // "onde a loja ajuda": formulário aberto antes da atualização não manda o campo → a escolha gravada fica como está (o serviço recusa valor fora das duas opções)
    await S.setFreeShipping(u, { freeAboveCents: free ? fromDecimal(free) : null, capCents: fromDecimal(cap), mode: fd.has("mode") ? String(fd.get("mode")) : undefined });
  });
  done(r, "Frete grátis salvo.", "#frete-gratis");
}

export type QuoteTestState = { error?: string; options?: (ShippingOption & { priceLabel: string })[]; unavailable?: string | null; zip?: string };
export async function testQuoteAction(_: QuoteTestState, fd: FormData): Promise<QuoteTestState> {
  let out: Awaited<ReturnType<typeof S.testShippingQuote>> | null = null;
  // R-235: o peso do pacote é digitado em GRAMAS (mesma leitura e mesmo texto da aba Frete e medidas). Página aberta antes da atualização manda `weightKg` e não
  // manda `weightG`: recusa — nunca lê "0,25" (kg) como gramas em silêncio.
  if (!fd.has("weightG")) return { error: STALE_WEIGHT_FORM };
  const peso = unitWeightGramsFromGrams(fd.get("weightG"));
  if ("error" in peso) return { error: peso.error };
  const r = await runAdminAction(async (u) => {
    out = await S.testShippingQuote(u, { destinationZip: fd.get("destinationZip"), offerId: fd.get("offerId") || null, quantity: fd.get("quantity") || 1,
      weightKg: peso.grams === null ? null : peso.grams / 1000, heightCm: fd.get("heightCm") || null, widthCm: fd.get("widthCm") || null, lengthCm: fd.get("lengthCm") || null,
      subtotalCents: String(fd.get("subtotal") ?? "").trim() ? fromDecimal(String(fd.get("subtotal"))) : 0 });
  });
  if (r.error || !out) return { error: r.error ?? "Não foi possível testar." };
  const o = out as Awaited<ReturnType<typeof S.testShippingQuote>>;
  const brl = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const d = String(fd.get("destinationZip") ?? "").replace(/\D/g, "").slice(0, 8);         // só o CEP normalizado volta à tela
  return { zip: d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : undefined, unavailable: o.unavailableReason,
    options: o.options.map((x) => ({ ...x, priceLabel:
      x.providerId === "pickup" ? "Sem custo (cliente retira)"
      : x.priceStatus === "free" ? (x.storeSubsidyCents ? `Grátis (a loja paga ${brl(x.storeSubsidyCents)})` : "Grátis (frete grátis configurado)")
      : x.priceStatus === "not_quoted" ? "A combinar (sem cotação)"
      : x.storeSubsidyCents ? `${brl(x.priceCents)} (cotado ${brl(x.priceCents + x.storeSubsidyCents)}; a loja paga ${brl(x.storeSubsidyCents)})`
      : brl(x.priceCents) })) };
}

"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStepUp } from "@/modules/auth/step-up";
import { runAdminAction } from "@/lib/admin-action";
import { db } from "@/lib/db";
import { fromDecimal } from "@/lib/money";
import { addQuoteItem, updateQuoteItem, removeQuoteItem, updateQuoteTerms, changeQuoteStatus, convertQuoteToOrder } from "@/modules/quotes/quotes.service";
import { seenQuoteStatus as seen } from "@/modules/quotes/quote-admin-input";
import type { QuoteStatus } from "@/generated/prisma/enums";
import { endOfStoreDay } from "@/lib/dates";

/** 2ª revisão do #69 (N-3): orçamento JÁ ENVIADO pede o código para mudar itens ou condições (o cliente aprova o que estiver na tela). */
const editKey = async (quoteId: string) => ((await db.quote.findUnique({ where: { id: quoteId }, select: { status: true } }))?.status === "sent" ? "quote.edit_sent" : "quote.edit");

const money = (v: FormDataEntryValue | null) => (v && String(v).trim() ? fromDecimal(String(v)) : null);
const done = (id: string, r: { error?: string }) => { revalidatePath(`/admin/orcamentos/${id}`); revalidatePath("/admin/orcamentos"); redirect(`/admin/orcamentos/${id}${r.error ? `?erro=${encodeURIComponent(r.error)}` : "?ok=1"}`); };

export async function addItemAction(fd: FormData) {
  const id = String(fd.get("quoteId"));
  done(id, await runAdminAction(async (u) => { await requireStepUp(u, fd, await editKey(id) === "quote.edit_sent" ? "quote.edit_sent" : "quote.edit"); await addQuoteItem(u, id, { offerId: fd.get("offerId") || null, description: fd.get("description") || null, quantity: Number(fd.get("quantity")), unitPriceCents: money(fd.get("unitPrice")) }, seen(fd)); }));
}
export async function updateItemAction(fd: FormData) {
  const id = String(fd.get("quoteId"));
  done(id, await runAdminAction(async (u) => { await requireStepUp(u, fd, await editKey(id) === "quote.edit_sent" ? "quote.edit_sent" : "quote.edit"); await updateQuoteItem(u, String(fd.get("itemId")), { quantity: Number(fd.get("quantity")), unitPriceCents: money(fd.get("unitPrice")) }, seen(fd)); }));
}
export async function removeItemAction(fd: FormData) {
  const id = String(fd.get("quoteId"));
  done(id, await runAdminAction(async (u) => { await requireStepUp(u, fd, await editKey(id) === "quote.edit_sent" ? "quote.edit_sent" : "quote.edit"); await removeQuoteItem(u, String(fd.get("itemId")), seen(fd)); }));
}
export async function termsAction(fd: FormData) {
  const id = String(fd.get("quoteId"));
  done(id, await runAdminAction(async (u) => {
    await requireStepUp(u, fd, await editKey(id) === "quote.edit_sent" ? "quote.edit_sent" : "quote.edit");
    const valid = String(fd.get("validUntil") ?? "").trim();
    await updateQuoteTerms(u, id, { discountCents: money(fd.get("discount")) ?? 0, shippingCents: money(fd.get("shipping")), validUntil: valid ? endOfStoreDay(valid) : undefined, adminNotes: fd.get("adminNotes") || null }, seen(fd));
  }));
}
export async function statusAction(fd: FormData) {
  const id = String(fd.get("quoteId"));
  done(id, await runAdminAction(async (u) => {
    const to = String(fd.get("status")) as QuoteStatus;
    if (to === "sent") await requireStepUp(u, fd, "quote.send");     // revisão do #69 (P-2): o preço enviado vira o que o cliente aprova
    await changeQuoteStatus(u, id, to, undefined, seen(fd));
  }));
}
export async function convertAction(fd: FormData) {
  const id = String(fd.get("quoteId"));
  let orderId = "";
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "quote.convert");                    // revisão do #69 (P-2): vira pedido com os valores do orçamento
    const out = await convertQuoteToOrder(u, id, {
      name: fd.get("name"), email: fd.get("email"), phone: fd.get("phone"), notes: fd.get("notes") || null,
      address: { zip: fd.get("zip"), street: fd.get("street"), number: fd.get("number"), complement: fd.get("complement") || null, district: fd.get("district"), city: fd.get("city"), state: fd.get("state"), recipient: fd.get("recipient") || null },
    });
    orderId = out.orderId;
  });
  if (r.error) done(id, r);
  redirect(`/admin/pedidos/${orderId}`);
}

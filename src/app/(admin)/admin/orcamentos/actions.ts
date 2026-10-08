"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runAdminAction } from "@/lib/admin-action";
import { fromDecimal } from "@/lib/money";
import { addQuoteItem, updateQuoteItem, removeQuoteItem, updateQuoteTerms, changeQuoteStatus, convertQuoteToOrder } from "@/modules/quotes/quotes.service";
import type { QuoteStatus } from "@/generated/prisma/enums";

const money = (v: FormDataEntryValue | null) => (v && String(v).trim() ? fromDecimal(String(v)) : null);
/** estado que o atendente VIU (campo `from`): edição de tela antiga vira conflito em vez de alterar uma decisão posterior */
const seen = (fd: FormData) => ({ expectedFrom: (String(fd.get("from") ?? "") || undefined) as QuoteStatus | undefined });
const done = (id: string, r: { error?: string }) => { revalidatePath(`/admin/orcamentos/${id}`); revalidatePath("/admin/orcamentos"); redirect(`/admin/orcamentos/${id}${r.error ? `?erro=${encodeURIComponent(r.error)}` : "?ok=1"}`); };

export async function addItemAction(fd: FormData) {
  const id = String(fd.get("quoteId"));
  done(id, await runAdminAction(async (u) => { await addQuoteItem(u, id, { offerId: fd.get("offerId") || null, description: fd.get("description") || null, quantity: Number(fd.get("quantity")), unitPriceCents: money(fd.get("unitPrice")) }, seen(fd)); }));
}
export async function updateItemAction(fd: FormData) {
  const id = String(fd.get("quoteId"));
  done(id, await runAdminAction(async (u) => { await updateQuoteItem(u, String(fd.get("itemId")), { quantity: Number(fd.get("quantity")), unitPriceCents: money(fd.get("unitPrice")) }, seen(fd)); }));
}
export async function removeItemAction(fd: FormData) {
  const id = String(fd.get("quoteId"));
  done(id, await runAdminAction(async (u) => { await removeQuoteItem(u, String(fd.get("itemId")), seen(fd)); }));
}
export async function termsAction(fd: FormData) {
  const id = String(fd.get("quoteId"));
  done(id, await runAdminAction(async (u) => {
    const valid = String(fd.get("validUntil") ?? "").trim();
    await updateQuoteTerms(u, id, { discountCents: money(fd.get("discount")) ?? 0, shippingCents: money(fd.get("shipping")), validUntil: valid ? new Date(`${valid}T23:59:00-03:00`) : undefined, adminNotes: fd.get("adminNotes") || null }, seen(fd));
  }));
}
export async function statusAction(fd: FormData) {
  const id = String(fd.get("quoteId"));
  const from = String(fd.get("from") ?? "") as QuoteStatus;   // estado que o atendente VIU: decisão obsoleta vira conflito
  done(id, await runAdminAction(async (u) => { await changeQuoteStatus(u, id, String(fd.get("status")) as QuoteStatus, undefined, { expectedFrom: from || undefined }); }));
}
export async function convertAction(fd: FormData) {
  const id = String(fd.get("quoteId"));
  let orderId = "";
  const r = await runAdminAction(async (u) => {
    const out = await convertQuoteToOrder(u, id, {
      name: fd.get("name"), email: fd.get("email"), phone: fd.get("phone"), notes: fd.get("notes") || null,
      address: { zip: fd.get("zip"), street: fd.get("street"), number: fd.get("number"), complement: fd.get("complement") || null, district: fd.get("district"), city: fd.get("city"), state: fd.get("state"), recipient: fd.get("recipient") || null },
    });
    orderId = out.orderId;
  });
  if (r.error) done(id, r);
  redirect(`/admin/pedidos/${orderId}`);
}

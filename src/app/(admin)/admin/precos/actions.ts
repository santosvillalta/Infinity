"use server";
import { revalidatePath } from "next/cache";
import { revalidateStore } from "@/lib/store-revalidate";
import { redirect } from "next/navigation";
import { runAdminAction } from "@/lib/admin-action";
import { requireStepUp } from "@/modules/auth/step-up";
import { fromDecimal } from "@/lib/money";
import { setChannelPrice, setPriceTiers, zeroPriceWarning } from "@/modules/pricing/pricing.service";
import { db } from "@/lib/db";

const money = (v: FormDataEntryValue | null) => (v && String(v).trim() ? fromDecimal(String(v)) : null);
const date = (v: FormDataEntryValue | null) => (v && String(v).trim() ? new Date(`${v}:00-03:00`) : null); // datetime-local em horário de SP
// preço muda o cartão e a página do produto: a loja se renova só quando salvou (B-3 da revisão do #166)
// `aviso` (RG-3): preço salvo, mas a promoção vigente o deixa em R$ 0,00 (a opção sai da venda) — não é erro, é atenção
const back = (offerId: string, r: { error?: string }, aviso?: string | null) => { revalidatePath("/admin/precos"); revalidatePath(`/admin/precos/${offerId}`); if (!r.error) revalidateStore(); redirect(`/admin/precos/${offerId}${r.error ? `?erro=${encodeURIComponent(r.error)}` : aviso ? `?ok=1&aviso=${encodeURIComponent(aviso.slice(0, 400))}` : "?ok=1"}`); };

/** Tela simples: só o novo preço. O sistema decide canal (site), vigência, histórico, auditoria. */
export async function quickPriceAction(fd: FormData) {
  const offerId = String(fd.get("offerId"));
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "price.set");                         // revisão do #69 (P-2): preço muda o que o cliente paga
    const current = await db.channelPrice.findFirst({ where: { offerId, channel: { code: "site" } } });
    await setChannelPrice(u, { channelCode: "site", offerId, regularPriceCents: money(fd.get("price")), isActive: true,
      promoPriceCents: current?.promoPriceCents, promoStartsAt: current?.promoStartsAt, promoEndsAt: current?.promoEndsAt, wholesalePriceCents: current?.wholesalePriceCents, wholesaleMinQty: current?.wholesaleMinQty });
  });
  back(offerId, r, r.error ? null : await zeroPriceWarning(offerId).catch(() => null));
}
/** "Mais opções": promocional com período, atacado, ativo/inativo. */
export async function advancedPriceAction(fd: FormData) {
  const offerId = String(fd.get("offerId"));
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "price.advanced");
    await setChannelPrice(u, { channelCode: "site", offerId, regularPriceCents: money(fd.get("price")), promoPriceCents: money(fd.get("promo")), promoStartsAt: date(fd.get("promoStart")), promoEndsAt: date(fd.get("promoEnd")),
      wholesalePriceCents: money(fd.get("wholesale")), wholesaleMinQty: fd.get("wholesaleMin") ? Number(fd.get("wholesaleMin")) : null, isActive: fd.get("isActive") === "on" });
  });
  back(offerId, r, r.error ? null : await zeroPriceWarning(offerId).catch(() => null));
}
export async function tiersAction(fd: FormData) {
  const offerId = String(fd.get("offerId")); const channelPriceId = String(fd.get("channelPriceId"));
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "price.tiers");
    const tiers = String(fd.get("tiers") ?? "").split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const [q, p] = l.split(/[;=]/); return { minQty: Number(q), unitPriceCents: fromDecimal(p.trim()) }; });
    await setPriceTiers(u, channelPriceId, tiers);
  });
  back(offerId, r);
}

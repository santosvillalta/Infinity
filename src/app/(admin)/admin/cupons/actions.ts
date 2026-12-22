"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { runAdminAction, type ActionState } from "@/lib/admin-action";
import { backWith } from "@/lib/admin-feedback";
import { requireStepUp } from "@/modules/auth/step-up";
import { couponSummary } from "@/modules/coupons/coupon-rules";
import { createCoupon, setCouponActive, updateCoupon } from "@/modules/coupons/coupons-admin.service";

/*
 * Painel › Cupons (docs/03-funcionalidades/CUPONS_PAINEL.md). Finas: permissão (`coupons.write`), regras, trava, "foto" e auditoria
 * ficam no SERVIÇO. Criar, editar e reativar dão desconto = código do aplicativo ANTES de tudo (B1); pausar só tira desconto.
 */
const FIELDS = ["code", "type", "value", "minSubtotal", "maxUses", "maxUsesPerCustomer", "startsAt", "endsAt"] as const;
const form = (fd: FormData) => Object.fromEntries(FIELDS.map((k) => [k, String(fd.get(k) ?? "")]));
const idOf = (fd: FormData) => String(fd.get("id") ?? "").replace(/[^0-9a-f-]/gi, "").slice(0, 36);

export async function createCouponAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  let id = ""; let what = "";
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "coupon.save");
    const c = await createCoupon(u, { ...form(fd), isActive: fd.get("isActive") === "on" });
    id = c.id; what = couponSummary(c);
  });
  if (r.error) return r;
  revalidatePath("/admin/cupons");
  redirect(`/admin/cupons/${id}?msg=${encodeURIComponent(`Cupom criado: ${what}. Teste no carrinho com uma conta de cliente.`)}`);
}

export async function updateCouponAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const id = idOf(fd); let what = "";
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "coupon.save");
    what = couponSummary(await updateCoupon(u, id, form(fd), String(fd.get("fingerprint") ?? "")));
  });
  if (r.error) return r;
  revalidatePath("/admin/cupons");
  redirect(`/admin/cupons/${id}?msg=${encodeURIComponent(`Cupom salvo: ${what}.`)}`);
}

export async function pauseCouponAction(fd: FormData) {
  const id = idOf(fd);
  const r = await runAdminAction(async (u) => { await setCouponActive(u, id, false, String(fd.get("fingerprint") ?? "")); });
  revalidatePath("/admin/cupons");
  backWith(`/admin/cupons/${id}`, r, "Cupom pausado: o código já não dá desconto no carrinho.");
}

export async function resumeCouponAction(fd: FormData) {
  const id = idOf(fd);
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "coupon.resume");
    await setCouponActive(u, id, true, String(fd.get("fingerprint") ?? ""));
  });
  revalidatePath("/admin/cupons");
  backWith(`/admin/cupons/${id}`, r, "Cupom reativado: o código volta a dar desconto (dentro da validade e dos limites).");
}

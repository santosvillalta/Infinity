"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runAdminAction, formToObject } from "@/lib/admin-action";
import { revalidateStore } from "@/lib/store-revalidate";
import { recordMovement, recordInventoryCount, reverseMovement } from "@/modules/inventory/inventory.service";
import { setStockDisplayThreshold } from "@/modules/store-settings/store-settings.service";
import { backWith } from "@/lib/admin-feedback";
// a loja também se renova, SÓ se o lançamento deu certo: o estoque muda o "Disponível" dos cartões (Arquiteto 13; M-3 da revisão do #159)
const done = (productId: string, r: { error?: string }) => { revalidatePath(`/admin/estoque/${productId}`); revalidatePath("/admin/estoque"); if (!r.error) revalidateStore(); if (r.error) redirect(`/admin/estoque/${productId}?erro=${encodeURIComponent(r.error)}`); };
export async function movementAction(fd: FormData) { const id = String(fd.get("productId")); done(id, await runAdminAction(async (u) => { await recordMovement(u, formToObject(fd)); })); }
export async function countAction(fd: FormData) { const id = String(fd.get("productId")); done(id, await runAdminAction(async (u) => { await recordInventoryCount(u, { productId: id, counted: Number(fd.get("counted")), note: String(fd.get("note") ?? "") || undefined }); })); }
export async function reverseAction(fd: FormData) { const id = String(fd.get("productId")); done(id, await runAdminAction(async (u) => { await reverseMovement(u, String(fd.get("movementId")), String(fd.get("note") ?? "estorno")); })); }

/** Teto do "mostrar o número de estoque" na loja (pedido do dono, 31/10). A loja se renova só se gravou. */
export async function stockDisplayAction(fd: FormData) {
  let threshold = 0;
  const r = await runAdminAction(async (u) => { threshold = (await setStockDisplayThreshold(u, fd.get("threshold"))).threshold; });
  revalidatePath("/admin/estoque");
  if (!r.error) revalidateStore();
  backWith("/admin/estoque", r, threshold === 0 ? "Salvo: a loja não mostra mais o número de unidades, só \"Em estoque\"." : `Salvo: a loja mostra o número de unidades até ${threshold.toLocaleString("pt-BR")}; acima disso, só "Em estoque".`);
}

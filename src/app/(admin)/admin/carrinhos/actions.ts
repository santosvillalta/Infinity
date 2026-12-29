"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { runAdminAction, type ActionState } from "@/lib/admin-action";
import { createSharedCart, disableSharedCart, previewItems, rebuildSharedCard } from "@/modules/shared-cart/shared-cart.service";

/* Painel › Carrinho para cliente (docs/03-funcionalidades/R-232_CARRINHO_POR_LINK.md). Finas: permissão e regras ficam no SERVIÇO. */
export type NewSharedCart = { name: string; validityDays: number; items: { offerId: string; quantity: number }[] };

export async function createSharedCartAction(input: NewSharedCart): Promise<ActionState> {
  let id = "";
  const r = await runAdminAction(async (u) => { id = (await createSharedCart(u, input)).id; });
  if (r.error) return r;
  revalidatePath("/admin/carrinhos");
  redirect(`/admin/carrinhos/${id}`);
}

export async function previewSharedCartAction(items: NewSharedCart["items"]) {
  let preview: Awaited<ReturnType<typeof previewItems>> | null = null;
  const r = await runAdminAction(async (u) => { preview = await previewItems(u, items); });
  return { error: r.error, preview: preview as Awaited<ReturnType<typeof previewItems>> | null };
}

export async function rebuildSharedCardAction(fd: FormData): Promise<void> {
  const id = String(fd.get("id") ?? "");
  await runAdminAction(async (u) => { await rebuildSharedCard(u, id); });
  revalidatePath(`/admin/carrinhos/${id.replace(/[^0-9a-f-]/gi, "").slice(0, 36)}`);
}

export async function disableSharedCartAction(fd: FormData): Promise<void> {
  const id = String(fd.get("id") ?? "");
  await runAdminAction(async (u) => { await disableSharedCart(u, id); });
  revalidatePath("/admin/carrinhos");
  revalidatePath(`/admin/carrinhos/${id.replace(/[^0-9a-f-]/gi, "").slice(0, 36)}`);
}

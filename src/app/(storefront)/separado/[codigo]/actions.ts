"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ensureCartToken } from "@/modules/cart/cart.session";
import { assertCartWrite } from "@/modules/cart/write-limit";
import { addSharedCartToCart } from "@/modules/shared-cart/shared-cart.service";
import { trustedRequestIp } from "@/lib/request-ip";
import { DomainError } from "@/lib/errors";

export type SharedCartState = { error?: string };
const NONE_AVAILABLE = "Nenhum destes produtos está disponível agora.";

/** "Colocar no meu carrinho" — a ÚNICA escrita do link. Só o código vem do navegador; itens, preço e estoque são do servidor. */
export async function addSharedCartAction(_prev: SharedCartState, fd: FormData): Promise<SharedCartState> {
  const code = String(fd.get("code") ?? "");
  const token = await ensureCartToken();
  const ip = await trustedRequestIp();
  try {
    assertCartWrite(token, ip);                                     // R-236: conta uma alteração
    const { added } = await addSharedCartToCart(code, token, null);
    if (!added) return { error: NONE_AVAILABLE };
  } catch (e) {
    if (e instanceof DomainError) { revalidatePath(`/separado/${encodeURIComponent(code)}`); return { error: e.message }; }
    console.error(e);
    return { error: "Não foi possível atualizar o carrinho." };
  }
  revalidatePath("/", "layout");
  redirect("/carrinho");
}

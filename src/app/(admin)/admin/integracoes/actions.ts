"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runAdminAction } from "@/lib/admin-action";
import { connectMercadoLivre, disconnectMercadoLivre, syncListings, previewOrdersFromApi } from "@/modules/marketplace/marketplace.service";
import { ChannelError } from "@/modules/marketplace/ports/sales-channel";

const done = (r: { error?: string }, extra = "") => { revalidatePath("/admin/integracoes"); redirect(`/admin/integracoes${r.error ? `?erro=${encodeURIComponent(r.error)}` : `?ok=1${extra}`}`); };

/** Conecta a conta com o token obtido no OAuth do Mercado Livre. O token nunca volta para a tela. */
export async function connectAction(fd: FormData) {
  done(await runAdminAction(async (u) => {
    await connectMercadoLivre(u, { accessToken: String(fd.get("accessToken") ?? "").trim(), refreshToken: String(fd.get("refreshToken") ?? "").trim() || null });
  }));
}
export async function disconnectAction() {
  done(await runAdminAction(async (u) => { await disconnectMercadoLivre(u); }));
}
export async function syncListingsAction() {
  done(await runAdminAction(async (u) => {
    try { await syncListings(u); } catch (e) { if (e instanceof ChannelError) throw new Error(e.message); throw e; }
  }));
}
/** Lê pedidos e gera a PRÉVIA no fluxo de importação (Etapa 18); a confirmação é lá. */
export async function readOrdersAction(fd: FormData) {
  let importId: string | null = null;
  const r = await runAdminAction(async (u) => {
    const desde = String(fd.get("since") ?? "").trim();
    const since = desde ? new Date(`${desde}T00:00:00-03:00`) : new Date(Date.now() - 30 * 86_400_000);
    try { importId = (await previewOrdersFromApi(u, since)).importId; }
    catch (e) { if (e instanceof ChannelError) throw new Error(e.message); throw e; }
  });
  if (r.error) done(r);
  revalidatePath("/admin/integracoes");
  redirect(importId ? `/admin/importacao/${importId}` : "/admin/integracoes?ok=1&vazio=1");
}

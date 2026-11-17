"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runAdminAction } from "@/lib/admin-action";
import { requireStepUp } from "@/modules/auth/step-up";
import { disconnectMercadoLivre, previewOrdersFromApi } from "@/modules/marketplace/marketplace.service";
import { readMercadoLivreNow } from "@/modules/marketplace/ml-mirror.service";
import { setMlSaleNotices } from "@/modules/marketplace/ml-sale-notices.service";
import { startMercadoLivreConnect } from "@/modules/marketplace/ml-connection.service";
import { setAdsTrackingConfig } from "@/modules/conversion-measurement";
import { ChannelError } from "@/modules/marketplace/ports/sales-channel";

const done = (r: { error?: string }, extra = "") => { revalidatePath("/admin/integracoes"); redirect(`/admin/integracoes${r.error ? `?erro=${encodeURIComponent(r.error)}` : `?ok=1${extra}`}`); };

/**
 * "Conectar com o Mercado Livre" (E1-a, R-161): pede o 2FA (`ml.connect`), cria o `state`/PKCE de uso único e leva ao site do ML.
 * Nenhum token passa pela tela: a volta é a rota /api/integrations/mercadolivre/callback.
 */
export async function connectAction(fd: FormData) {
  let url: string | null = null;
  const r = await runAdminAction(async (u) => { await requireStepUp(u, fd, "ml.connect"); url = (await startMercadoLivreConnect(u)).url; });
  if (r.error || !url) done(r.error ? r : { error: "Não foi possível começar a conexão." });
  redirect(url!);
}
export async function disconnectAction() {
  done(await runAdminAction(async (u) => { await disconnectMercadoLivre(u); }), "&ml=disconnected");
}
/** E1-b: "Ler agora" — um tick do espelho de anúncios e de vendas (as mesmas regras do worker-ml; só LÊ o ML). */
export async function readNowAction() {
  done(await runAdminAction(async (u) => { await readMercadoLivreNow(u); }), "&lido=1");
}
/** PR D: liga/desliga o e-mail ao dono a cada venda nova no ML (pedido do dono). */
export async function saleNoticesAction(fd: FormData) {
  done(await runAdminAction(async (u) => { await setMlSaleNotices(u, fd.get("on") === "1"); }), "&avisos=1");
}
/**
 * R-220: LIGAR ou TROCAR o código e o rótulo da conversão do Google Ads. O código AW- é o destino dos dados dos visitantes que aceitaram
 * os cookies: pede o código do celular (revisão do #233, M-2). Docs: docs/03-funcionalidades/MEDICAO_ANUNCIOS_GOOGLE.md.
 */
export async function saveAdsTrackingAction(fd: FormData) {
  done(await runAdminAction(async (u) => { await requireStepUp(u, fd, "ads.google_tag"); await setAdsTrackingConfig(u, { conversionId: String(fd.get("conversionId") ?? ""), purchaseLabel: String(fd.get("purchaseLabel") ?? "") }); }), "&anuncios=1");
}
/** R-220: DESLIGAR a medição (esvazia os dois campos). Não pede o código (lado seguro) e NÃO lê nada do formulário: não consegue ligar nem trocar. */
export async function disableAdsTrackingAction() {
  done(await runAdminAction(async (u) => { await setAdsTrackingConfig(u, { conversionId: "", purchaseLabel: "" }); }), "&anuncios=0");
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

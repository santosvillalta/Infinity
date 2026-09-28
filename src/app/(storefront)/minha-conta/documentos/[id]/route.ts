import { currentCustomer } from "@/lib/customer-session";
import { getCustomerDocument } from "@/modules/customers/customer-account.service";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";
import { analyticsContext } from "@/modules/analytics/session";
import { recordServerEvent } from "@/modules/analytics/collect";

export const dynamic = "force-dynamic";

/**
 * Download de documento do pedido (24B.2). Sessão do cliente + documento de pedido DESTE cliente (checado no `where`).
 * Qualquer outro caso (sem sessão, id de outra pessoa, inexistente, fixture em produção) → 404 genérico — nada revela
 * se o id existe. Arquivo vem do armazenamento PRIVADO; nunca há URL pública previsível.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const notFound = () => new Response("Não encontrado.", { status: 404, headers: { "Cache-Control": "private, no-store" } });
  const me = await currentCustomer();
  if (!me) return notFound();
  const doc = await getCustomerDocument(me.id, (await params).id);
  if (!doc) return notFound();
  const body = await getPrivateFileStorage().get(doc.storageKey);
  if (!body) return notFound();
  const ext = doc.contentType === "application/pdf" ? "pdf" : "xml";
  const name = `pedido-${doc.order.number}-${doc.kind === "nfe_danfe" ? "danfe" : "nfe"}.${ext}`;
  // 24B.3: só o TIPO do documento (sem pedido, cliente ou id) — sinal futuro de "documento procurado/ausente"
  try { await recordServerEvent(await analyticsContext({ create: false }), { type: "document_downloaded", meta: { kind: doc.kind } }); } catch { /* não bloqueia */ }
  return new Response(new Uint8Array(body), { headers: {
    "Content-Type": doc.contentType, "Content-Disposition": `attachment; filename="${name}"`,
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
  } });
}

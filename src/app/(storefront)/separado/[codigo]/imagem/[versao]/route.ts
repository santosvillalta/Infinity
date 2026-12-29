import { openSharedImage } from "@/modules/shared-cart/public-access";
import { CARD_TYPE, neutralCard } from "@/modules/shared-cart/share-card";
import { sharedCartImage } from "@/modules/shared-cart/shared-cart.service";
import { rateLimitIpKey } from "@/lib/client-ip";

/** R-232: a imagem de prévia. Link que vale → os produtos; vencido, desligado, inexistente ou falha na montagem → a imagem da loja. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ codigo: string; versao: string }> }) {
  const { codigo } = await params;
  const link = await openSharedImage(codigo, rateLimitIpKey(req.headers));
  if (link.kind === "busy") return new Response(null, { status: 429, headers: { "Retry-After": "60" } });
  const data = link.kind === "ok" ? (await sharedCartImage(link.view)).data : await neutralCard();
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": CARD_TYPE,
      // curto e privado: desligar o link vale logo; quem guarda a prévia é o WhatsApp
      "Cache-Control": "private, max-age=300",
      "X-Robots-Tag": "noindex",
    },
  });
}

import { env } from "@config/env";
import { isProductionRuntime } from "@/lib/runtime-guard";
import { readOutboxMessage } from "@/integrations/email/outbox/outbox-sender";

export const dynamic = "force-dynamic";

/**
 * SÓ desenvolvimento/prévia com EMAIL_TRANSPORT=outbox: o HTML do e-mail gravado, como o cliente o vê (celular, escuro e
 * claro seguem o navegador); 404 em qualquer outro caso (produção, sem o transporte de teste, id fora do formato).
 * ATENÇÃO (revisão do #68, B-1): a CSP declarada abaixo pode ser SOBRESCRITA pela global de `next.config.ts` (`/:path*`) — não
 * conte com ela. A proteção real é o layout (tudo escapado, sem HTML cru, sem script) e a rota não existir em produção.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const notFound = () => new Response("Não encontrado", { status: 404 });
  if (isProductionRuntime() || env.EMAIL_TRANSPORT !== "outbox") return notFound();
  const { id } = await params;
  const m = readOutboxMessage(id);
  if (!m) return notFound();
  return new Response(m.html, { headers: {
    "content-type": "text/html; charset=utf-8", "x-content-type-options": "nosniff", "cache-control": "no-store",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src http: https: data:; base-uri 'none'; form-action 'none'" } });
}

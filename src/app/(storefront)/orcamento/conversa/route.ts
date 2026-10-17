import { entityReplyRoute } from "@/lib/entity-conversation-route";
import { quoteAccessFromRequest } from "@/modules/quotes/quote-access-request";
import { addEntityCustomerMessage } from "@/modules/support/support.service";

export const dynamic = "force-dynamic";

/**
 * "Falar com o cliente": resposta pela consulta do orçamento — o mesmo acesso da página (sessão de consulta por código, conta com o
 * e-mail do orçamento; SEC-01). Fica em /orcamento/* porque os cookies da consulta só valem nesse caminho.
 */
export async function POST(req: Request) {
  return entityReplyRoute(req, async (f) => addEntityCustomerMessage({ kind: "quote", quoteNumber: f.quoteNumber ?? "" }, { quote: await quoteAccessFromRequest() },
    { message: f.message, clientKey: f.clientKey }));
}

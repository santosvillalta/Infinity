import { NextResponse, type NextRequest } from "next/server";
import { handleWebhook } from "@/modules/payments/payments.service";
import { isAcceptableContentType, readLimitedBody, WebhookBodyTooLargeError, WEBHOOK_MAX_BYTES } from "@/modules/payments/webhook-guard";
import { recordOpsSignal } from "@/modules/ops/ops-signals";

export const dynamic = "force-dynamic";

/**
 * Webhook do Mercado Pago (26A.7). Barato → caro: Content-Type, TAMANHO (lido com teto, sem confiar no Content-Length),
 * depois o serviço (estrutura → assinatura → id → consulta ao gateway → efeito idempotente).
 * Respostas: 2xx para aceito/ignorado; 4xx para requisição inválida (não vale reenviar); 500 só em falha nossa —
 * o gateway reenvia e o evento é reprocessado. Nunca devolve stack; logs sem corpo, assinatura, token ou dado pessoal.
 */
export async function POST(req: NextRequest) {
  if (!isAcceptableContentType(req.headers.get("content-type"))) return NextResponse.json({ accepted: false, reason: "content-type não suportado" }, { status: 415 });
  let rawBody: string;
  try { rawBody = await readLimitedBody(req, WEBHOOK_MAX_BYTES); }
  catch (e) {
    if (e instanceof WebhookBodyTooLargeError) return NextResponse.json({ accepted: false, reason: "payload acima do limite" }, { status: 413 });
    return NextResponse.json({ accepted: false, reason: "payload ilegível" }, { status: 400 });
  }
  const headers: Record<string, string | null> = { "x-signature": req.headers.get("x-signature"), "x-request-id": req.headers.get("x-request-id") };
  // só os parâmetros que a validação usa (nada arbitrário segue adiante)
  const q = req.nextUrl.searchParams;
  const query: Record<string, string | undefined> = { "data.id": q.get("data.id") ?? undefined, id: q.get("id") ?? undefined, type: q.get("type") ?? undefined, topic: q.get("topic") ?? undefined };
  try {
    const r = await handleWebhook("mercadopago", headers, rawBody, query);
    if (!r.accepted) console.warn(`webhook mercadopago recusado: ${r.reason ?? "?"}`);
    // R-23 (ALERTAS_SEGURANCA_EMAIL.md §9): assinatura recusada vira sinal de operação (chave secreta errada = pagamentos sem aviso);
    // só o fato e o código — a resposta ao Mercado Pago não muda nem ESPERA (revisão do #163, M-1: `void`; com o banco fora a gravação
    // esperaria o timeout do Prisma). O sinal nunca lança e grava no máximo 1 linha a cada 5 min
    if (r.httpStatus === 401) void recordOpsSignal("webhook_rejected", { key: "mercadopago", status: 401 });
    const { httpStatus, ...body } = r;
    return NextResponse.json({ accepted: body.accepted, duplicated: body.duplicated, processed: body.processed, ...(body.reason ? { reason: body.reason } : {}) }, { status: httpStatus });
  } catch (e) {
    console.error(`webhook mercadopago: falha ao processar (${e instanceof Error ? e.name : "erro"})`);
    void recordOpsSignal("webhook_error", { key: "mercadopago", status: 500 });   // aqui o banco provavelmente está fora: nunca esperar
    return NextResponse.json({ accepted: false }, { status: 500 });
  }
}

import { NextResponse, type NextRequest } from "next/server";
import { trustedRequestIp } from "@/lib/request-ip";
import { readLimitedBody, WebhookBodyTooLargeError } from "@/modules/payments/webhook-guard";
import { acceptMercadoLivreNotification, ML_NOTIFICATION_MAX_BYTES } from "@/modules/marketplace/ml-notifications.service";

export const dynamic = "force-dynamic";

/**
 * Avisos do Mercado Livre (docs/03-funcionalidades/MERCADO_LIVRE_INTEGRACAO.md §5.3 e §21). O ML não assina: o corpo é só um "toque".
 * Aqui só se VALIDA e GRAVA (resposta rápida, nenhuma chamada ao ML); o worker-ml busca o recurso pela API depois.
 * Desligado por padrão (`channelsConfig.mercadoLivre.notificationsEnabled`): responde 200 e descarta. Logs sem corpo.
 */
export async function POST(req: NextRequest) {
  let raw: string;
  try { raw = await readLimitedBody(req, ML_NOTIFICATION_MAX_BYTES); }
  catch (e) {
    if (e instanceof WebhookBodyTooLargeError) return NextResponse.json({ accepted: false }, { status: 413 });
    return NextResponse.json({ accepted: false }, { status: 400 });
  }
  try {
    const r = await acceptMercadoLivreNotification(raw, { ip: await trustedRequestIp() });
    if (!r.stored && r.reason !== "disabled" && r.reason !== "duplicate") console.warn(`webhook mercadolivre não gravado: ${r.reason}`);
    return NextResponse.json({ accepted: r.stored }, { status: r.httpStatus });
  } catch (e) {
    // falha nossa (banco fora): 500 faz o ML reenviar; o poll de 10 min cobre de qualquer jeito
    console.error(`webhook mercadolivre: falha ao gravar (${e instanceof Error ? e.name : "erro"})`);
    return NextResponse.json({ accepted: false }, { status: 500 });
  }
}

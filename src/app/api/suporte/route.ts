import { ZodError } from "zod";
import { DomainError } from "@/lib/errors";
import { currentCustomer } from "@/lib/customer-session";
import { addCustomerMessage, createSupportCase } from "@/modules/support/support.service";
import { analyticsContext } from "@/modules/analytics/session";
import { recordServerEvent } from "@/modules/analytics/collect";
import { supportConfig } from "@config/support";

export const dynamic = "force-dynamic";
const json = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Cliente abre atendimento ou responde (Etapa 26). Rota própria porque Server Actions limitam o corpo a 1 MB (anexos).
 * Defesas, nesta ordem: mesma origem (CSRF) → sessão do cliente → multipart → tamanho declarado → service (dono no
 * where, `.strict()` contra campos extras, texto simples, conteúdo do arquivo verificado, limites, rate limit, idempotência).
 * Nunca registra corpo da mensagem, nome de arquivo ou e-mail em log/analytics.
 */
export async function POST(req: Request) {
  const origin = req.headers.get("origin"); const host = req.headers.get("host") ?? new URL(req.url).host;
  let originHost: string | null = null; try { originHost = origin ? new URL(origin).host : null; } catch { /* inválida */ }
  if (!originHost || originHost !== host) return json(403, { error: "Origem não permitida." });
  const me = await currentCustomer();
  if (!me) return json(401, { error: "Sua sessão expirou. Entre novamente — seu texto continua aqui." });
  if (!(req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) return json(415, { error: "Formato inválido." });
  const declared = Number(req.headers.get("content-length") ?? "NaN");
  if (!Number.isFinite(declared) || declared > supportConfig.attachments.maxRequestBytes) return json(413, { error: "Envio grande demais. Reduza o número ou o tamanho dos arquivos." });
  let form: FormData;
  try { form = await req.formData(); } catch { return json(400, { error: "Não foi possível ler o envio." }); }
  const files = form.getAll("files").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f && f.size > 0);
  if (files.length > supportConfig.attachments.maxPerMessage) return json(400, { error: `Envie no máximo ${supportConfig.attachments.maxPerMessage} arquivos por mensagem.` });
  if (files.some((f) => f.size > supportConfig.attachments.maxBytes)) return json(400, { error: `Cada arquivo pode ter até ${Math.round(supportConfig.attachments.maxBytes / 1024 / 1024)} MB.` });
  // todos os campos de texto vão ao service: campo desconhecido (status, responsável, prioridade…) é RECUSADO lá (.strict())
  const fields: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string" && k !== "action") fields[k] = v;
  const action = String(form.get("action") ?? "");
  try {
    const incoming = await Promise.all(files.map(async (f) => ({ bytes: Buffer.from(await f.arrayBuffer()), name: f.name, declaredType: f.type })));
    const ctx = await analyticsContext({ create: false }).catch(() => ({}));
    if (action === "create") {
      const r = await createSupportCase(me.id, fields, incoming);                        // `intent`/`category` já validados (enum) no serviço
      // dúvida sobre produto: assunto e tipo são os do servidor (o que veio do navegador foi ignorado) — nunca o slug no analytics
      if (r.created) await recordServerEvent(ctx, { type: "support_case_created", meta: fields.productSlug ? { intent: "question", category: "product", origin: "product", attachments: incoming.length }
        : { intent: fields.intent, category: fields.category ?? "other", origin: fields.aboutReturn ? "return" : fields.orderNumber ? "order" : "account", attachments: incoming.length } });
      return json(200, { ok: true, number: r.number, created: r.created });
    }
    if (action === "reply") {
      const r = await addCustomerMessage(me.id, fields, incoming);
      if (!r.duplicate) {
        await recordServerEvent(ctx, { type: "support_reply_sent", meta: { author: "customer", attachments: incoming.length } });
        if (r.reopened) await recordServerEvent(ctx, { type: "support_case_reopened", meta: { by: "customer" } });
      }
      return json(200, { ok: true, duplicate: r.duplicate, reopened: r.reopened });
    }
    return json(400, { error: "Ação inválida." });
  } catch (e) {
    if (e instanceof ZodError) return json(400, { error: "Confira os campos: algo não foi aceito." });
    if (e instanceof DomainError) return json(e.code === "not_found" ? 404 : 400, { error: e.code === "not_found" ? "Não foi possível encontrar isto na sua conta." : e.message, field: e.field });
    console.error("[suporte] envio", (e as Error)?.name ?? "erro");                   // sem corpo/arquivo/cliente no log
    return json(500, { error: "Não foi possível enviar agora. Sua mensagem não foi perdida na tela — tente de novo em instantes." });
  }
}

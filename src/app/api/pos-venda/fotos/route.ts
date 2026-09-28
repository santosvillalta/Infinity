import { ZodError } from "zod";
import { DomainError } from "@/lib/errors";
import { currentCustomer } from "@/lib/customer-session";
import { addAfterSalesAttachments } from "@/modules/after-sales/attachments.service";
import { analyticsContext } from "@/modules/analytics/session";
import { recordServerEvent } from "@/modules/analytics/collect";
import { returnsConfig } from "@config/returns";

export const dynamic = "force-dynamic";
const json = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Fotos do cliente para a PRÓPRIA solicitação de pós-venda (Etapa 25). Rota própria porque Server Actions limitam o
 * corpo a 1 MB. Defesas, nesta ordem: mesma origem (CSRF) → sessão do cliente → tamanho declarado → nº/tamanho de
 * arquivos → service (dono no where, conteúdo verificado, metadados removidos, limite por solicitação, rate limit).
 */
export async function POST(req: Request) {
  const origin = req.headers.get("origin"); const host = req.headers.get("host") ?? new URL(req.url).host;
  let originHost: string | null = null; try { originHost = origin ? new URL(origin).host : null; } catch { /* inválida */ }
  if (!originHost || originHost !== host) return json(403, { error: "Origem não permitida." });
  const me = await currentCustomer();
  if (!me) return json(401, { error: "Sua sessão expirou. Entre novamente." });
  if (!(req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) return json(415, { error: "Formato inválido." });
  const declared = Number(req.headers.get("content-length") ?? "NaN");
  if (!Number.isFinite(declared) || declared > returnsConfig.attachments.maxRequestBytes) return json(413, { error: "Envio grande demais. Reduza o número ou o tamanho das fotos." });
  let form: FormData;
  try { form = await req.formData(); } catch { return json(400, { error: "Não foi possível ler o envio." }); }
  const files = form.getAll("photos").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f);
  if (files.length > returnsConfig.attachments.maxFiles) return json(400, { error: `Envie no máximo ${returnsConfig.attachments.maxFiles} fotos.` });
  if (files.some((f) => f.size > returnsConfig.attachments.maxBytes)) return json(400, { error: `Cada foto pode ter até ${Math.round(returnsConfig.attachments.maxBytes / 1024 / 1024)} MB.` });
  try {
    const photos = await Promise.all(files.map(async (f) => ({ bytes: Buffer.from(await f.arrayBuffer()) })));
    const r = await addAfterSalesAttachments(me.id, String(form.get("requestId") ?? ""), photos);
    try { await recordServerEvent(await analyticsContext({ create: false }), { type: "after_sales_attachment_added", meta: { count: r.added } }); } catch { /* não bloqueia */ }
    return json(200, { ok: true, added: r.added, total: r.total });
  } catch (e) {
    if (e instanceof ZodError) return json(400, { error: "Solicitação inválida." });
    if (e instanceof DomainError) return json(e.name === "NotFoundError" ? 404 : 400, { error: e.message });
    console.error("[pós-venda fotos]", (e as Error).name);
    return json(500, { error: "Não foi possível enviar agora. Tente de novo em instantes." });
  }
}

import { ZodError } from "zod";
import { DomainError } from "@/lib/errors";
import { createRateLimiter } from "@/lib/rate-limit";
import { rateLimitIpKey } from "@/lib/client-ip";
import { requestPublicMaintenance } from "@/modules/quotes/maintenance.service";
import { analyticsContext } from "@/modules/analytics/session";
import { recordServerEvent } from "@/modules/analytics/collect";
import { maintenanceLimits } from "@config/maintenance";

export const dynamic = "force-dynamic";

/** Solicitações por IP (instância única — ver lib/rate-limit). Chave própria, não compartilha com analytics. */
const limiter = createRateLimiter(maintenanceLimits.rate);
const json = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Envio da manutenção guiada (multipart: `payload` JSON + `photos[]`). Rota própria porque Server Actions
 * limitam o corpo a 1 MB. Defesas, nesta ordem: mesma origem (CSRF) → tamanho declarado → rate limit →
 * honeypot → nº/tamanho de arquivos → schema estrito e validação do conteúdo das fotos no service.
 */
export async function POST(req: Request) {
  // CSRF: o navegador sempre manda Origin em POST; tem de ser o próprio site (Host, ou o host da URL montada pelo Next)
  const origin = req.headers.get("origin"); const host = req.headers.get("host") ?? new URL(req.url).host;
  let originHost: string | null = null; try { originHost = origin ? new URL(origin).host : null; } catch { /* inválida */ }
  if (!originHost || originHost !== host) return json(403, { error: "Origem não permitida." });
  if (!(req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) return json(415, { error: "Formato inválido." });
  const declared = Number(req.headers.get("content-length") ?? "NaN");
  if (!Number.isFinite(declared) || declared > maintenanceLimits.maxRequestBytes) return json(413, { error: "Envio grande demais. Reduza o número ou o tamanho das fotos." });

  // IP de origem CONFIÁVEL (revisão do trilho, A2): o 1º valor do X-Forwarded-For vem do visitante e trocava a chave a cada
  // envio. Sem política de IP (só fora de produção: a prontidão bloqueia) não há chave por IP — vale o limite por e-mail.
  const ip = rateLimitIpKey(req.headers);
  const hit = ip ? limiter.hit(`manutencao:${ip}`) : null;
  if (hit && !hit.allowed) return json(429, { error: `Muitas solicitações seguidas. Tente de novo em ${Math.ceil(hit.retryAfterSeconds / 60)} min.` });

  let form: FormData;
  try { form = await req.formData(); } catch { return json(400, { error: "Não foi possível ler o envio." }); }
  if (String(form.get("website") ?? "") !== "") return json(400, { error: "Não foi possível enviar." });   // honeypot (bots)

  const files = form.getAll("photos").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f);
  if (files.length > maintenanceLimits.maxPhotos) return json(400, { error: `Envie no máximo ${maintenanceLimits.maxPhotos} fotos.`, field: "photos" });
  if (files.some((f) => f.size > maintenanceLimits.maxPhotoBytes)) return json(400, { error: `Cada foto pode ter até ${Math.round(maintenanceLimits.maxPhotoBytes / 1024 / 1024)} MB.`, field: "photos" });

  let payload: unknown;
  try { payload = JSON.parse(String(form.get("payload") ?? "")); } catch { return json(400, { error: "Dados inválidos." }); }

  try {
    const photos = await Promise.all(files.map(async (f) => ({ bytes: Buffer.from(await f.arrayBuffer()) })));
    const r = await requestPublicMaintenance(payload, photos, { ip });
    // analytics: só categórico (grupos e nº de fotos); `recordServerEvent` nunca lança e a falha não derruba o envio
    if (!r.reused) {
      try { await recordServerEvent(await analyticsContext({ create: false }), { type: "maintenance_request_submitted", meta: { groups: r.groups, photos: files.length } }); }
      catch { /* analytics não bloqueia */ }
    }
    return json(200, { ok: true, quoteNumber: r.quoteNumber });
  } catch (e) {
    if (e instanceof ZodError) { const i = e.issues[0]; return json(400, { error: i?.message ?? "Confira os dados.", field: String(i?.path?.[0] ?? "") }); }
    if (e instanceof DomainError) return json(e.code === "rate_limited" ? 429 : 400, { error: e.message, field: e.field ?? null });
    console.error("[manutencao]", (e as Error).name);
    return json(500, { error: "Não foi possível enviar agora. Tente de novo em instantes." });
  }
}

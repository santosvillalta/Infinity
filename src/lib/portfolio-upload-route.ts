/**
 * ENVIO de foto/vídeo da tela Trabalhos (`POST /api/painel/trabalhos/[id]/midia` — fora do middleware do `/admin`, que corta o corpo em
 * 10 MB). Rota própria porque Server Actions limitam o corpo a 1 MB.
 * Um arquivo por envio (o celular perde só aquele se a rede cair). Defesas, nesta ordem, ANTES de ler o corpo: mesma origem (CSRF) →
 * tamanho declarado (sem ele, recusa) → permissão → limite por pessoa. Depois: tamanho real de cada parte → tipo pelo CONTEÚDO, limpeza
 * (`validatePortfolioFile`) → serviço (trava, tetos, nada órfão). Desenho: docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §4.1.
 */
import { DomainError, NotFoundError } from "@/lib/errors";
import { createRateLimiter } from "@/lib/rate-limit";
import { hasPermission, type SessionUser } from "@/modules/auth/rbac";
import { addMedia } from "@/modules/portfolio/portfolio.service";
import { validatePortfolioFile } from "@/modules/portfolio/media-validate";
import { portfolioLimits as L } from "@config/portfolio";

const limiter = createRateLimiter(L.uploadRate);
const json = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const isFile = (v: FormDataEntryValue | null): v is File => typeof v === "object" && v !== null && "arrayBuffer" in v;

export async function handlePortfolioUpload(req: Request, user: SessionUser, caseId: string): Promise<Response> {
  const origin = req.headers.get("origin"); const host = req.headers.get("host") ?? new URL(req.url).host;
  let originHost: string | null = null; try { originHost = origin ? new URL(origin).host : null; } catch { /* inválida */ }
  if (!originHost || originHost !== host) return json(403, { error: "Origem não permitida." });
  const declared = Number(req.headers.get("content-length") ?? "NaN");
  if (!Number.isFinite(declared) || declared > L.requestMaxBytes) return json(413, { error: "Arquivo grande demais. Vídeo até 20 MB e foto até 8 MB." });
  if (!hasPermission(user, "portfolio.write")) return json(403, { error: "Sem permissão para a tela Trabalhos." });
  if (!(req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) return json(415, { error: "Formato inválido." });
  const hit = limiter.hit(`trabalhos:${user.id}`);
  if (!hit.allowed) return json(429, { error: `Muitos envios seguidos. Tente de novo em ${Math.ceil(hit.retryAfterSeconds / 60)} min.` });

  let form: FormData;
  try { form = await req.formData(); } catch { return json(400, { error: "Não foi possível ler o envio." }); }
  const file = form.get("file"); const poster = form.get("poster");
  if (!isFile(file) || file.size === 0) return json(400, { error: "Escolha uma foto ou um vídeo.", field: "file" });
  if (file.size > Math.max(L.photoMaxBytes, L.videoMaxBytes)) return json(413, { error: "Arquivo grande demais. Vídeo até 20 MB e foto até 8 MB.", field: "file" });
  if (isFile(poster) && poster.size > L.posterMaxBytes) return json(413, { error: "A capa do vídeo é grande demais.", field: "file" });
  try {
    const upload = validatePortfolioFile({ bytes: Buffer.from(await file.arrayBuffer()), name: file.name, declaredType: file.type,
      poster: isFile(poster) && poster.size ? Buffer.from(await poster.arrayBuffer()) : null });
    const r = await addMedia(user, caseId, { phase: form.get("phase"), file: upload, alt: form.get("alt"), confirmPrivacy: form.get("confirmPrivacy") === "on" });
    return json(200, { ok: true, id: r.id });
  } catch (e) {
    if (e instanceof NotFoundError) return json(404, { error: e.message });
    if (e instanceof DomainError) return json(400, { error: e.message, field: e.field ?? null });
    console.error("[trabalhos:envio]", (e as Error).name);                     // sem conteúdo, nome de arquivo nem caminho
    return json(500, { error: "Não foi possível enviar agora. Tente de novo em instantes." });
  }
}

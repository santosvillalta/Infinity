/**
 * Defesas que vêm ANTES de ler o corpo, comuns a toda rota de envio de arquivo do painel (foto de produto, mídia de Trabalhos) — rotas
 * próprias porque Server Actions limitam o corpo a 1 MB. Uma fonte só (M-1 da revisão do #159): mudar a regra de origem ou de tamanho
 * aqui vale para todas. Ordem: mesma origem (CSRF) → tamanho declarado (sem ele, recusa) → permissão → multipart → limite por pessoa.
 * Devolve a resposta de recusa, ou `null` para a rota seguir.
 */
import type { createRateLimiter } from "@/lib/rate-limit";
import type { Permission } from "@config/roles";
import { hasPermission, type SessionUser } from "@/modules/auth/rbac";

export const panelJson = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
export const isUploadFile = (v: FormDataEntryValue | null): v is File => typeof v === "object" && v !== null && "arrayBuffer" in v;

export function guardPanelUpload(req: Request, user: SessionUser, o: { permission: Permission; requestMaxBytes: number; tooBig: string; forbidden: string;
  limiter: ReturnType<typeof createRateLimiter>; rateKey: string }): Response | null {
  const origin = req.headers.get("origin"); const host = req.headers.get("host") ?? new URL(req.url).host;
  let originHost: string | null = null; try { originHost = origin ? new URL(origin).host : null; } catch { /* inválida */ }
  if (!originHost || originHost !== host) return panelJson(403, { error: "Origem não permitida." });
  const declared = Number(req.headers.get("content-length") ?? "NaN");
  if (!Number.isFinite(declared) || declared > o.requestMaxBytes) return panelJson(413, { error: o.tooBig });
  if (!hasPermission(user, o.permission)) return panelJson(403, { error: o.forbidden });
  if (!(req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) return panelJson(415, { error: "Formato inválido." });
  const hit = o.limiter.hit(`${o.rateKey}:${user.id}`);
  if (!hit.allowed) return panelJson(429, { error: `Muitos envios seguidos. Tente de novo em ${Math.ceil(hit.retryAfterSeconds / 60)} min.` });
  return null;
}

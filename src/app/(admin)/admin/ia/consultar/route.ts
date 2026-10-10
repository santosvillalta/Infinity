import { ZodError } from "zod";
import { DomainError } from "@/lib/errors";
import { ForbiddenError } from "@/modules/auth/rbac";
import { askAi } from "@/modules/ai/agent/chat.service";
import { guardPost, json } from "../http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Infinity AI R1 — faz UMA pergunta (somente leitura). Defesas em ../http.ts; regras no serviço. */
export async function POST(req: Request) {
  const g = await guardPost(req);
  if (g instanceof Response) return g;
  try {
    const r = await askAi(g.user, g.body, { signal: req.signal });
    return json(200, r);
  } catch (e) {
    if (e instanceof ForbiddenError) return json(403, { error: "Você não tem acesso à consulta por IA." });
    if (e instanceof ZodError) return json(400, { error: "Confira a pergunta: algo não foi aceito." });
    if (e instanceof DomainError) return json(e.code === "not_found" ? 404 : 400, { error: e.message });
    console.error("[ai-chat] rota", (e as Error)?.name ?? "erro");
    return json(500, { error: "Não foi possível concluir a consulta agora." });
  }
}

import { ZodError } from "zod";
import { DomainError } from "@/lib/errors";
import { ForbiddenError } from "@/modules/auth/rbac";
import { cancelAiRequest } from "@/modules/ai/agent/chat.service";
import { guardPost, json } from "../http";

export const dynamic = "force-dynamic";

/** Infinity AI R1 — cancela a consulta EM ANDAMENTO do próprio usuário. A reserva de consumo NÃO é devolvida. */
export async function POST(req: Request) {
  const g = await guardPost(req);
  if (g instanceof Response) return g;
  try { return json(200, await cancelAiRequest(g.user, g.body)); }
  catch (e) {
    if (e instanceof ForbiddenError) return json(403, { error: "Você não tem acesso à consulta por IA." });
    if (e instanceof ZodError) return json(400, { error: "Pedido inválido." });
    if (e instanceof DomainError) return json(e.code === "not_found" ? 404 : 400, { error: e.code === "not_found" ? "Consulta não encontrada." : e.message });
    console.error("[ai-chat] cancelar", (e as Error)?.name ?? "erro");
    return json(500, { error: "Não foi possível cancelar agora." });
  }
}

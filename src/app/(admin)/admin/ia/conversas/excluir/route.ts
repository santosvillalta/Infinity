import { ZodError } from "zod";
import { DomainError } from "@/lib/errors";
import { ForbiddenError } from "@/modules/auth/rbac";
import { deleteConversation } from "@/modules/ai/agent/chat.service";
import { guardPost, json } from "../../http";

export const dynamic = "force-dynamic";

/** Infinity AI — exclui uma conversa do PRÓPRIO usuário (texto apagado; ledger de consumo e auditoria preservados). */
export async function POST(req: Request) {
  const g = await guardPost(req);
  if (g instanceof Response) return g;
  try { return json(200, await deleteConversation(g.user, g.body)); }
  catch (e) {
    if (e instanceof ForbiddenError) return json(403, { error: "Você não tem acesso à consulta por IA." });
    if (e instanceof ZodError) return json(400, { error: "Pedido inválido." });
    if (e instanceof DomainError && e.code === "not_found") return json(404, { error: "Conversa não encontrada." });
    console.error("[ai-chat] excluir", (e as Error)?.name ?? "erro");
    return json(500, { error: "Não foi possível excluir agora." });
  }
}

import { ZodError } from "zod";
import { DomainError } from "@/lib/errors";
import { ForbiddenError } from "@/modules/auth/rbac";
import { cancelProposal } from "@/modules/ai/agent/proposals.service";
import { guardPost, json } from "../../http";

export const dynamic = "force-dynamic";

/**
 * Infinity AI — Bloco 1: cancela uma proposta AGUARDANDO do próprio usuário. Defesas em ../../http.ts (origem, JSON,
 * tamanho, usuário relido do banco). Proposta de outro usuário ou inexistente ⇒ 404. Não executa nada.
 */
export async function POST(req: Request) {
  const g = await guardPost(req);
  if (g instanceof Response) return g;
  try { return json(200, { proposal: await cancelProposal(g.user, g.body) }); }
  catch (e) {
    if (e instanceof ForbiddenError) return json(403, { error: "Você não tem acesso ao Infinity AI." });
    if (e instanceof ZodError) return json(400, { error: "Pedido inválido." });
    if (e instanceof DomainError) return json(e.code === "not_found" ? 404 : 400, { error: e.code === "not_found" ? "Proposta não encontrada." : e.message });
    console.error("[ai-proposal] cancelar", (e as Error)?.name ?? "erro");
    return json(500, { error: "Não foi possível cancelar agora." });
  }
}

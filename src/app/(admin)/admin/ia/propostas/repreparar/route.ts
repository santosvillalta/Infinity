import { ZodError } from "zod";
import { DomainError } from "@/lib/errors";
import { ForbiddenError } from "@/modules/auth/rbac";
import { getProposalView, reprepareProposal } from "@/modules/ai/agent/proposals.service";
import { guardPost, json } from "../../http";

export const dynamic = "force-dynamic";

/**
 * Infinity AI — Bloco 1: PREPARA DE NOVO uma proposta do próprio usuário (nova leitura das condições, nova proposta com
 * novo prazo). Não chama a IA e não executa nada. Mesma `requestKey` ⇒ mesma proposta (sem duplicar).
 */
export async function POST(req: Request) {
  const g = await guardPost(req);
  if (g instanceof Response) return g;
  try {
    const r = await reprepareProposal(g.user, g.body);
    // a prévia é montada com a sessão RELIDA depois de gravar (`r.user`), não com a do início da requisição
    if (r.kind === "proposal") return json(200, { status: "proposal", proposalId: r.proposalId, proposal: await getProposalView(r.user, r.proposalId) });
    return json(200, { status: r.kind === "clarify" ? "clarify" : "refused", message: r.message });
  } catch (e) {
    if (e instanceof ForbiddenError) return json(403, { error: "Você não tem acesso ao Infinity AI." });
    if (e instanceof ZodError) return json(400, { error: "Pedido inválido." });
    if (e instanceof DomainError) return json(e.code === "not_found" ? 404 : 400, { error: e.code === "not_found" ? "Proposta não encontrada." : e.message });
    console.error("[ai-proposal] repreparar", (e as Error)?.name ?? "erro");
    return json(500, { error: "Não foi possível preparar de novo agora." });
  }
}

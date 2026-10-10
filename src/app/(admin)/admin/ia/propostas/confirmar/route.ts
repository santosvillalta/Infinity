import { ZodError } from "zod";
import { DomainError } from "@/lib/errors";
import { ForbiddenError } from "@/modules/auth/rbac";
import { confirmProposal } from "@/modules/ai/actions/executor";
import { guardPost, json } from "../../http";

export const dynamic = "force-dynamic";

/**
 * Infinity AI — AI-05: CONFIRMA e EXECUTA uma proposta do próprio usuário. Único ponto de entrada da execução: exige o
 * clique (com a impressão digital da prévia exibida, as ciências e a 2ª confirmação quando irreversível). Não chama a
 * IA. Defesas: mesma origem, JSON, tamanho, usuário relido do banco (http.ts) + todas as conferências do executor.
 * Resposta 200 traz o resultado (executada / mudou / falhou / recusada / já tratada) e o estado ATUAL da proposta.
 */
export async function POST(req: Request) {
  const g = await guardPost(req);
  if (g instanceof Response) return g;
  try {
    const r = await confirmProposal(g.user, g.body);
    return json(200, { outcome: r.outcome, code: r.code, message: r.message, proposal: r.proposal });
  } catch (e) {
    if (e instanceof ForbiddenError) return json(403, { error: "Você não tem acesso ao Infinity AI." });
    if (e instanceof ZodError) return json(400, { error: "Pedido inválido." });
    if (e instanceof DomainError) return json(e.code === "not_found" ? 404 : 400, { error: e.code === "not_found" ? "Proposta não encontrada." : e.message });
    console.error("[ai-proposal] confirmar", (e as Error)?.name ?? "erro");
    return json(500, { error: "Não foi possível executar agora. Nada foi alterado." });
  }
}

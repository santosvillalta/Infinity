import { currentUser } from "@/lib/auth";
import { DomainError } from "@/lib/errors";
import { ForbiddenError } from "@/modules/auth/rbac";
import { getProposalView } from "@/modules/ai/agent/proposals.service";
import { json } from "../../http";

export const dynamic = "force-dynamic";

/**
 * Infinity AI — Bloco 1: estado ATUAL de uma proposta do PRÓPRIO usuário. Leitura sem efeito: não chama a IA e não
 * renova o prazo. Outro usuário ou inexistente ⇒ 404 (sem distinguir). Sem permissão atual ⇒ conteúdo não exibido.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return json(401, { error: "Sua sessão expirou. Entre novamente." });
  try { return json(200, { proposal: await getProposalView(user, (await ctx.params).id) }); }
  catch (e) {
    if (e instanceof ForbiddenError) return json(403, { error: "Você não tem acesso ao Infinity AI." });
    if (e instanceof DomainError && e.code === "not_found") return json(404, { error: "Proposta não encontrada." });
    console.error("[ai-proposal] ler", (e as Error)?.name ?? "erro");
    return json(500, { error: "Não foi possível abrir a proposta agora." });
  }
}

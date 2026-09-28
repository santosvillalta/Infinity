/**
 * FERRAMENTAS TIPADAS (24B.2.5) — o único jeito de uma sugestão (da IA ou de um insight) virar ação. Nunca SQL livre.
 * Cada ferramenta: nome estável, classe de risco, esquema de entrada (Zod), permissão e execução via SERVICE existente.
 * Regra desta etapa: SÓ risco baixo existe, e toda execução exige confirmação HUMANA explícita (quem clica é o admin);
 * a IA pode no máximo PROPOR os argumentos. Médio/alto (descrição, visibilidade, preço, estoque, fiscal, pagamento,
 * permissões) ficam reservados — não há ferramenta para eles.
 */
import { z } from "zod";
import { ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import type { SessionUser } from "@/modules/auth/rbac";
import { addAliasSchema, addSearchAlias, deactivateSearchAlias } from "@/modules/search/search-aliases.service";

export type ToolRisk = "low" | "medium" | "high";
type Tool<S extends z.ZodTypeAny> = {
  name: string; risk: ToolRisk; description: string; input: S;
  run: (user: SessionUser, input: z.infer<S>) => Promise<unknown>;
};

export const AI_TOOLS = {
  addSearchAlias: {
    name: "addSearchAlias", risk: "low",
    description: "Adiciona um termo ao vocabulário da busca (sinônimo, nome em inglês, erro comum…) apontando para um produto, categoria ou termo. Reversível; verifica a busca depois de gravar.",
    input: addAliasSchema,
    run: (user, input) => addSearchAlias(user, input, { source: "insight" }),
  } satisfies Tool<typeof addAliasSchema>,
  removeSearchAlias: {
    name: "removeSearchAlias", risk: "low",
    description: "Desativa um termo do vocabulário da busca (desfaz uma adição). O histórico fica.",
    input: z.object({ id: z.string().uuid(), reason: z.string().max(280).optional() }).strict(),
    run: (user, input) => deactivateSearchAlias(user, input),
  } satisfies Tool<z.ZodObject<{ id: z.ZodString; reason: z.ZodOptional<z.ZodString> }, "strict">>,
} as const;
export type ToolName = keyof typeof AI_TOOLS;

/** Esquema JSON das ferramentas para um provedor PROPOR chamadas (nunca executar). */
export const toolCatalog = () => Object.values(AI_TOOLS).map((t) => ({ name: t.name, risk: t.risk, description: t.description }));

/**
 * Executa uma ferramenta CONFIRMADA por um humano. `confirmedByHuman` precisa ser true (vem do clique no painel);
 * risco diferente de "low" é recusado nesta etapa. Auditoria registra a origem (insight) — o service audita a mutação.
 */
export async function executeConfirmedTool(user: SessionUser, name: string, raw: unknown, ctx: { confirmedByHuman: boolean; insightId?: string }) {
  const tool = (AI_TOOLS as Record<string, Tool<z.ZodTypeAny>>)[name];
  if (!tool) throw new ValidationError("Ferramenta desconhecida.", "tool");
  if (!ctx.confirmedByHuman) throw new ValidationError("Ação precisa de confirmação de uma pessoa.", "tool");
  if (tool.risk !== "low") throw new ValidationError("Ações de risco médio/alto não estão habilitadas.", "tool");
  const input = tool.input.parse(raw);
  const result = await tool.run(user, input);
  await audit({ actorType: "user", actorId: user.id, action: "ai.tool.executed", entityType: "tool", entityId: tool.name,
    after: { tool: tool.name, risk: tool.risk, insightId: ctx.insightId ?? null, confirmedByHuman: true, status: (result as { status?: string })?.status ?? null } });
  return result;
}

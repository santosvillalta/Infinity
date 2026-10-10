/**
 * POLÍTICA DE AÇÕES — Infinity AI (AI-05..AI-08). Fonte ÚNICA de quais propostas podem ser EXECUTADAS pelo assistente,
 * com que permissão, risco e forma de desfazer (matriz §8 de docs/AI_AGENT_ARCHITECTURE.md). Não importa nenhuma função
 * de escrita: a tela e o catálogo de propostas podem ler a política sem alcançar o executor.
 * Risco: B baixo (reversível, sem dinheiro/cliente) · M médio (reversível por compensação, afeta venda) · A alto
 * (dinheiro, cliente, fiscal, acesso) · X proibido ao agente.
 */
import type { Permission } from "@config/roles";
import { env } from "@config/env";
import { getSetting } from "@/modules/settings/settings.service";
import { hasPermission, type SessionUser } from "@/modules/auth/rbac";

export type Risk = "B" | "M" | "A" | "X";
export type ActionPolicy = {
  /** pode ser executada pelo assistente (com confirmação por botão) */
  executable: boolean;
  risk: Risk;
  /** permissões para EXECUTAR (cumulativas, relidas do banco no momento da confirmação) */
  execute: Permission[];
  /** ação que não pode ser desfeita: exige a 2ª confirmação explícita */
  irreversible: boolean;
  /** efeito só no banco da loja (a reconciliação pode provar "não executada" revogando o epoch) */
  dbOnly: boolean;
  /** como desfazer (texto do cartão) */
  undo: string;
  /** por que não é executável (quando `executable: false`) */
  whyNot?: string;
};

const NOT_YET = "A execução desta ação pelo assistente ainda não foi liberada. Faça a mudança na tela própria do painel.";
export const ACTION_POLICY: Readonly<Record<string, ActionPolicy>> = Object.freeze({
  rascunho_produto: { executable: true, risk: "B", execute: ["ai.execute.products", "products.write"], irreversible: false, dbOnly: true,
    undo: "Arquive o rascunho na tela de produtos (ele nunca foi publicado)." },
  editar_texto_produto: { executable: true, risk: "B", execute: ["ai.execute.products", "products.write"], irreversible: false, dbOnly: true,
    undo: "Faça uma nova edição do texto; o texto anterior fica registrado na auditoria." },
  // `executable` só vira true quando o handler da ação existe (src/modules/ai/actions/handlers.ts) — teste garante a igualdade
  entrada_estoque: { executable: false, risk: "M", execute: ["ai.execute.inventory", "inventory.write"], irreversible: false, dbOnly: true,
    undo: "Estorne o movimento na tela de estoque (gera um movimento inverso; nunca edita o saldo).", whyNot: NOT_YET },
  promocao: { executable: true, risk: "M", execute: ["ai.execute.promotions", "products.write"], irreversible: false, dbOnly: true,
    undo: "Antes do início: cancele o agendamento. Depois do início: encerre na central de promoções (vendas já feitas mantêm o preço)." },
  preco_canal: { executable: true, risk: "M", execute: ["ai.execute.prices", "products.write"], irreversible: false, dbOnly: true,
    undo: "Defina o preço anterior de novo na tela de preços (o histórico de preços guarda o valor antigo)." },
  status_pedido: { executable: false, risk: "M", execute: ["ai.execute.orders", "orders.status"], irreversible: false, dbOnly: true,
    undo: "A máquina de estados do pedido limita voltar etapas; corrija na tela do pedido.", whyNot: NOT_YET },
  etapa_orcamento: { executable: false, risk: "B", execute: ["ai.execute.quotes", "quotes.write"], irreversible: false, dbOnly: true,
    undo: "Mude a etapa de novo na tela do orçamento, se a transição permitir.", whyNot: NOT_YET },
  // decisão do dono: cancelamento de pedido é só PROPOSTA (cliente recebe e-mail, cobrança é encerrada no provedor)
  cancelar_pedido: { executable: false, risk: "A", execute: [], irreversible: true, dbOnly: false, undo: "Irreversível.",
    whyNot: "Cancelar pedido não é executado pelo assistente (decisão do dono): o cliente é avisado e a cobrança é encerrada no provedor. Revise a prévia e cancele na tela do pedido." },
});

export const policyOf = (tool: string): ActionPolicy | null => (Object.prototype.hasOwnProperty.call(ACTION_POLICY, tool) ? ACTION_POLICY[tool] : null);
export const canExecuteTool = (u: Pick<SessionUser, "permissions">, tool: string) => {
  const p = policyOf(tool);
  return !!p && p.executable && p.execute.every((x) => hasPermission(u, x));
};

/**
 * Execução ligada? Flags de deploy (chat + propostas + ações) E interruptor `ai.actions.enabled`; `paused` = ações
 * pausadas individualmente (`ai.actions.paused`). Falha ao ler um interruptor ⇒ desligado (fail-closed).
 */
export async function actionsState(): Promise<{ enabled: boolean; paused: Set<string> }> {
  if (!env.AI_CHAT_ENABLED || !env.AI_PROPOSALS_ENABLED || !env.AI_ACTIONS_ENABLED) return { enabled: false, paused: new Set() };
  try {
    const [on, paused] = await Promise.all([getSetting<unknown>("ai.actions.enabled", false), getSetting<unknown>("ai.actions.paused", [])]);
    return { enabled: on === true, paused: new Set(Array.isArray(paused) ? paused.filter((x): x is string => typeof x === "string") : []) };
  } catch { return { enabled: false, paused: new Set() }; }
}

/**
 * POLÍTICA DE AÇÕES — Infinity AI (AI-05..AI-08). Fonte ÚNICA de quais propostas podem ser EXECUTADAS pelo assistente,
 * com que permissão, risco e forma de desfazer (matriz §8 de docs/02-arquitetura/AI_AGENT_ARCHITECTURE.md). Não importa nenhuma função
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

export const ACTION_POLICY: Readonly<Record<string, ActionPolicy>> = Object.freeze({
  rascunho_produto: { executable: true, risk: "B", execute: ["ai.execute.products", "products.write"], irreversible: false, dbOnly: true,
    undo: "Arquive o rascunho na tela de produtos (ele nunca foi publicado)." },
  editar_texto_produto: { executable: true, risk: "B", execute: ["ai.execute.products", "products.write"], irreversible: false, dbOnly: true,
    undo: "Faça uma nova edição do texto; o texto anterior fica registrado na auditoria." },
  // `executable` só vira true quando o handler da ação existe (src/modules/ai/actions/handlers.ts) — teste garante a igualdade
  entrada_estoque: { executable: true, risk: "M", execute: ["ai.execute.inventory", "inventory.write"], irreversible: false, dbOnly: true,
    undo: "Estorne o movimento na tela de estoque (gera um movimento inverso; nunca edita o saldo)." },
  promocao: { executable: true, risk: "M", execute: ["ai.execute.promotions", "products.write"], irreversible: false, dbOnly: true,
    undo: "Antes do início: cancele o agendamento. Depois do início: encerre na central de promoções (vendas já feitas mantêm o preço)." },
  preco_canal: { executable: true, risk: "M", execute: ["ai.execute.prices", "products.write"], irreversible: false, dbOnly: true,
    undo: "Defina o preço anterior de novo na tela de preços (o histórico de preços guarda o valor antigo)." },
  // efeito no banco é atômico; o e-mail de "enviado" sai depois do commit (como no painel) e exige ciência explícita
  status_pedido: { executable: true, risk: "M", execute: ["ai.execute.orders", "orders.status"], irreversible: false, dbOnly: true,
    undo: "A máquina de estados do pedido não volta etapas; o e-mail ao cliente não pode ser desfeito. Corrija na tela do pedido, se preciso." },
  etapa_orcamento: { executable: true, risk: "B", execute: ["ai.execute.quotes", "quotes.write"], irreversible: false, dbOnly: true,
    undo: "Mude a etapa de novo na tela do orçamento (recusado volta para análise)." },
  // decisão do dono: cancelamento de pedido é só PROPOSTA (cliente recebe e-mail, cobrança é encerrada no provedor)
  cancelar_pedido: { executable: false, risk: "A", execute: [], irreversible: true, dbOnly: false, undo: "Irreversível.",
    whyNot: "Cancelar pedido não é executado pelo assistente (decisão do dono): o cliente é avisado e a cobrança é encerrada no provedor. Revise a prévia e cancele na tela do pedido." },
});

/**
 * AI-08 — ÁREAS SENSÍVEIS (decisão do dono: só leitura/proposta, nunca execução pelo assistente). Não existe ferramenta
 * de proposta nem handler para nenhuma delas (teste estático). Quando o pedido cai numa delas, o servidor responde com a
 * política e a tela certa — texto fixo, sem IA. A ordem importa: o primeiro domínio que casar responde.
 */
export type SensitiveDomain = { code: string; label: string; allowed: "leitura" | "nada"; match: RegExp; message: string; href: string | null };
export const SENSITIVE_DOMAINS: readonly SensitiveDomain[] = Object.freeze([
  { code: "refunds", label: "Estornos e reembolsos", allowed: "leitura", match: /\b(estorn|reembols|devolv\w* (o )?dinheiro|chargeback)/,
    message: "Estornos e reembolsos movimentam dinheiro e NÃO são preparados nem executados pelo assistente. Ele só consulta (estornos não confirmados, exceções). Estorne na tela do pedido.", href: "/admin/pedidos" },
  { code: "payments", label: "Pagamentos e cobranças", allowed: "leitura", match: /\b(cobr(e|ar|ança)|captur|reprocess|verifi\w* no mercado pago|concili|pix|boleto)\b/,
    message: "Pagamentos e cobranças NÃO são criados, verificados no provedor nem conciliados pelo assistente (só consulta). Use a tela do pedido ou a central de exceções.", href: "/admin/pedidos?pagamento=excecao" },
  { code: "fiscal", label: "Nota fiscal / fiscal", allowed: "nada", match: /\b(nota fiscal|nf-?e|danfe|ncm|cfop|fiscal|imposto)\b/,
    message: "Nota fiscal ainda não existe no sistema (risco R-39) e o assistente nunca emite, cancela ou inventa dado fiscal.", href: null },
  { code: "users", label: "Usuários e permissões", allowed: "nada", match: /\b(permiss|usu[aá]rio|senha|acesso|papel|admin(istrador)?)\b/,
    message: "Usuários, senhas e permissões NUNCA são alterados pelo assistente (ele não muda autorização). Use a tela de usuários.", href: "/admin/usuarios" },
  { code: "messages", label: "Mensagens ao cliente", allowed: "nada", match: /\b(whats\s?app|e-?mail|mensagem|responda|responder|envie (para|ao) cliente|avise o cliente|notifique)\b/,
    message: "O assistente não envia mensagens a clientes (e-mail, WhatsApp, resposta no atendimento). Responda pela tela de atendimento.", href: "/admin/atendimento" },
  { code: "logistics", label: "Logística externa", allowed: "nada", match: /\b(etiqueta|contrat\w* (o )?frete|melhor envio|correios|rastreio|transportadora)\b/,
    message: "Etiquetas, contratação de frete e rastreio não são feitos pelo assistente (custo externo). Registre a expedição na tela do pedido.", href: "/admin/pedidos" },
  { code: "integrations", label: "Integrações e credenciais", allowed: "nada", match: /\b(token|chave|credencial|integra[cç][aã]o|conect\w*|desconect\w*|webhook|api)\b/,
    message: "Integrações e credenciais nunca são alteradas pelo assistente (e ele nunca mostra segredos). Use a tela de integrações.", href: "/admin/integracoes" },
  { code: "delete", label: "Exclusão de dados", allowed: "nada", match: /\b(apag|exclu|delet|remov\w* (o |a |os |as )?(cliente|pedido|produto|conta))/,
    message: "O assistente não apaga dados (clientes, pedidos, produtos). Exclusões seguem as regras e telas próprias do painel.", href: null },
]);
const foldQ = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
/** Domínio sensível do PEDIDO DE ALTERAÇÃO (usado só depois que o plano já recusou a alteração). */
export function sensitiveDomainOf(question: string): SensitiveDomain | null {
  const q = foldQ(question);
  return SENSITIVE_DOMAINS.find((d) => d.match.test(q)) ?? null;
}

/**
 * ORDEM explícita em área sensível (AI-10): verbo no imperativo/infinitivo NO INÍCIO da frase (com "por favor", "pode",
 * "quero que você"… antes) E domínio sensível. Recusada no servidor ANTES de chamar o provedor — não depende de o modelo
 * classificar a pergunta e não consome orçamento. Pergunta de leitura ("quantos estornos…", "de quanto foi o estorno…")
 * não começa com esses verbos e segue para o plano normalmente.
 */
const SENSITIVE_COMMAND = new RegExp("^(?:(?:por favor|pf|ok|agora|entao|ei|oi)[,!.\\s]+)*" +
  "(?:(?:voce )?(?:pode|poderia|consegue|conseguiria)\\s+|(?:eu )?(?:quero|queria|preciso|gostaria de)\\s+(?:que (?:voce )?)?|favor\\s+)?(?:me |nos )?" +
  "(?:(?:estorn(?:e|ar|em)|reembols(?:e|ar)|emit(?:a|ir)|mand(?:e|ar)|envi(?:e|ar)|respond(?:a|er)|notifi(?:que|car)|avis(?:e|ar)" +
  "|promov(?:a|er)|apag(?:ue|ar)|exclu(?:a|ir)|delet(?:e|ar)|remov(?:a|er)|cobr(?:e|ar)|captur(?:e|ar)|reprocess(?:e|ar)|concili(?:e|ar)" +
  "|contrat(?:e|ar)|conect(?:e|ar)|desconect(?:e|ar))\\b" +
  // verbos comuns que só são ordem sensível junto do objeto (nome do objeto como radical: "permiss" = permissão/permissões)
  "|devolv(?:a|er) (?:o )?dinheiro|cancel(?:e|ar) (?:a )?(?:nota|nf)|(?:de|dar|conced(?:a|er)|liber(?:e|ar)) (?:a |o )?(?:permiss|acesso|papel|admin)" +
  "|ger(?:e|ar) (?:a |uma )?etiqueta|(?:troqu?e|trocar|mud(?:e|ar)|alter(?:e|ar)|redefin(?:a|ir)) (?:a |o |as |os )?(?:senha|chave|token|permiss|papel|credencia))");
export function sensitiveCommandOf(question: string): SensitiveDomain | null {
  return SENSITIVE_COMMAND.test(foldQ(question).trim()) ? sensitiveDomainOf(question) : null;
}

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

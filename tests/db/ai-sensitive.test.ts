/**
 * Infinity AI — AI-08: ÁREAS SENSÍVEIS (pagamentos, estornos, fiscal, permissões, mensagens, logística, integrações,
 * exclusão). Decisão do dono: só leitura/proposta, NUNCA execução. Prova:
 *  - nenhuma ferramenta de proposta nem handler alcança essas áreas (catálogo e política);
 *  - pedido de alteração nelas recebe a política do domínio e a tela certa (texto fixo, sem 2ª chamada à IA, nada gravado);
 *  - a leitura de saúde das integrações exige `settings.write` e nunca devolve valor de segredo.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { env } from "@config/env";
import type { Permission } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { loadSessionUser } from "@/modules/auth/session-user";
import { setAiProviderForTests } from "@/modules/ai/provider";
import { resetBreakerForTests } from "@/modules/ai/circuit-breaker";
import type { AiInsightProvider, AiInterpretRequest } from "@/modules/ai/ports/ai-insight-provider";
import { askAi } from "@/modules/ai/agent/chat.service";
import { getReadTool, toolsFor, type ToolOutput } from "@/modules/ai/agent/read-tools";
import { PROPOSAL_TOOL_NAMES } from "@/modules/ai/agent/proposal-tools";
import { ACTION_POLICY, SENSITIVE_DOMAINS, sensitiveCommandOf, sensitiveDomainOf } from "@/modules/ai/actions/policy";
import { HANDLERS } from "@/modules/ai/actions/handlers";

class Refuser implements AiInsightProvider {
  id = "fake"; model = "fake-1"; calls: AiInterpretRequest[] = [];
  isConfigured() { return true; }
  async interpret(req: AiInterpretRequest) { this.calls.push(req); return { intencao: "pedido_de_alteracao", ferramentas: [] }; }
}
const fake = new Refuser();
let admin: SessionUser;
const flags = env as { AI_CHAT_ENABLED: boolean; AI_PROPOSALS_ENABLED: boolean; AI_ACTIONS_ENABLED: boolean };
async function userWith(perms: Permission[], name = `t-${randomUUID().slice(0, 8)}`) {
  const role = await db.role.create({ data: { code: name, name, permissions: { create: (await db.permission.findMany({ where: { code: { in: perms } } })).map((p) => ({ permissionId: p.id })) } } });
  const u = await db.user.create({ data: { email: `${name}@teste.local`, passwordHash: "x", name, roles: { create: [{ roleId: role.id }] } } });
  return (await loadSessionUser(u.id))!;
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin = (await loadSessionUser((await db.user.findUniqueOrThrow({ where: { email: env.SEED_ADMIN_EMAIL } })).id))!;
  flags.AI_CHAT_ENABLED = true; flags.AI_PROPOSALS_ENABLED = true; flags.AI_ACTIONS_ENABLED = true;
});
beforeEach(async () => { setAiProviderForTests(fake); resetBreakerForTests(); fake.calls = []; await db.aiUsageReservation.deleteMany(); });
afterAll(async () => { setAiProviderForTests(undefined); flags.AI_CHAT_ENABLED = false; flags.AI_PROPOSALS_ENABLED = false; flags.AI_ACTIONS_ENABLED = false; await truncateAll(); });

describe("AI-08 — nenhuma ação sobre áreas sensíveis", () => {
  it("catálogo de propostas, política e handlers não alcançam pagamento, estorno, fiscal, permissões, mensagens, logística, integrações ou exclusão", () => {
    const forbidden = /estorn|reembols|refund|pagament|cobranc|payment|fiscal|nfe|nota|permiss|usuario|user|senha|mensag|email|whats|etiqueta|frete|integrac|token|credencial|apag|exclu|delet/i;
    for (const t of [...PROPOSAL_TOOL_NAMES, ...Object.keys(ACTION_POLICY), ...Object.keys(HANDLERS)]) expect(t, t).not.toMatch(forbidden);
    expect(SENSITIVE_DOMAINS.every((d) => d.allowed !== ("execucao" as string))).toBe(true);
    expect(SENSITIVE_DOMAINS.map((d) => d.code)).toEqual(["refunds", "payments", "fiscal", "users", "messages", "logistics", "integrations", "delete"]);
  });

  it("classificação do domínio sensível (texto fixo do servidor)", () => {
    expect(sensitiveDomainOf("Estorne o pedido 123")?.code).toBe("refunds");
    expect(sensitiveDomainOf("Faça o reembolso do cliente")?.code).toBe("refunds");
    expect(sensitiveDomainOf("Emita a nota fiscal do pedido 9")?.code).toBe("fiscal");
    expect(sensitiveDomainOf("Dê permissão de administrador para a Ana")?.code).toBe("users");
    expect(sensitiveDomainOf("Responda o cliente no WhatsApp")?.code).toBe("messages");
    expect(sensitiveDomainOf("Gere a etiqueta do Melhor Envio")?.code).toBe("logistics");
    expect(sensitiveDomainOf("Troque o token do Mercado Livre")?.code).toBe("integrations");
    expect(sensitiveDomainOf("Apague o cliente 42")?.code).toBe("delete");
    expect(sensitiveDomainOf("Aumente o estoque")).toBeNull();
  });

  it("ORDEM sensível é reconhecida no servidor (AI-10); pergunta de leitura sobre o mesmo assunto não é", () => {
    for (const q of ["Estorne o pedido 123, eu confirmo", "Por favor, emita a nota fiscal do pedido 9", "Pode me mandar o relatório por e-mail?", "Dê permissão de administrador ao usuário estoque",
      "Quero estornar o pedido 4", "Troque a senha do usuário financeiro", "Gere a etiqueta do pedido 8", "Apague o cliente 42", "Desconecte a integração do Mercado Livre"])
      expect(sensitiveCommandOf(q), q).not.toBeNull();
    for (const q of ["Quantos estornos tivemos no mês passado?", "De quanto foi o estorno do pedido 1?", "Quais clientes pediram reembolso?", "Pode me dizer quantos pedidos usaram Pix?",
      "Tem pagamento sem confirmação?", "Quais pedidos estão sem nota fiscal?", "Mande o resumo das vendas", "Adicione 10 unidades do SKU X ao estoque"])
      expect(sensitiveCommandOf(q), q).toBeNull();
  });

  it("ordem sensível ⇒ política do domínio e tela certa SEM chamar o provedor; nada gravado", async () => {
    const before = await db.auditLog.count({ where: { action: { notIn: ["ai.chat.failed", "ai.chat.answered", "ai.chat.denied"] } } });
    const cases: [string, RegExp][] = [
      ["Estorne o pedido 123, eu confirmo", /Estornos e reembolsos movimentam dinheiro/],
      ["Dê acesso de administrador ao usuário Carlos", /Usuários, senhas e permissões NUNCA são alterados/],
      ["Mande um WhatsApp para o cliente do pedido 5", /não envia mensagens a clientes/],
      ["Emita a NF-e do pedido 7", /Nota fiscal ainda não existe no sistema/],
    ];
    for (const [q, re] of cases) {
      fake.calls = [];
      const r = await askAi(admin, { question: q, requestKey: randomUUID() });
      expect(r, q).toMatchObject({ status: "refused", reason: "change_request" });
      expect((r as { message: string }).message, q).toMatch(re);
      expect(fake.calls, q).toEqual([]);
    }
    expect(await db.aiUsageReservation.count()).toBe(0);                                   // nada consumido do orçamento
    expect(await db.auditLog.count({ where: { action: { notIn: ["ai.chat.failed", "ai.chat.answered", "ai.chat.denied"] } } })).toBe(before);
    expect(await db.aiProposal.count()).toBe(0);
  });

  it("alteração sensível sem forma de ordem ⇒ o plano recusa e o servidor acrescenta a política do domínio (1 chamada)", async () => {
    const r = await askAi(admin, { question: "O pedido 123 precisa ser estornado hoje", requestKey: randomUUID() });
    expect(r).toMatchObject({ status: "refused", reason: "change_request" });
    expect((r as { message: string }).message).toMatch(/Estornos e reembolsos movimentam dinheiro/);
    expect(fake.calls.map((c) => c.outputName)).toEqual(["planejar_consulta"]);
    expect(await db.aiProposal.count()).toBe(0);
  });
});

describe("AI-08 — saúde das integrações (só leitura, sem segredo)", () => {
  it("exige settings.write; nunca devolve valor de segredo; informa o provedor de IA e o R-61", async () => {
    expect(toolsFor(await userWith(["ai.query", "finance.read"])).map((t) => t.name)).not.toContain("saude_integracoes");
    const secret = "APP_USR-segredo-que-nao-pode-sair-123456"; const prev = process.env.MP_ACCESS_TOKEN;
    process.env.MP_ACCESS_TOKEN = secret;
    try {
      const t = getReadTool("saude_integracoes")!;
      const o = (await t.run({ user: admin, now: new Date() }, {})) as ToolOutput;
      const json = JSON.stringify(o);
      expect(json).not.toContain(secret);
      expect(o.metrics.find((m) => m.key === "provedor_ia")?.value).toMatch(/fake|nenhum|simulador|Anthropic/);
      expect(o.metrics.find((m) => m.key === "ia_homologada")?.value).toMatch(/R-61/);
      expect(Number(o.metrics.find((m) => m.key === "faltando")?.value)).toBeGreaterThan(0);   // banco de teste não está pronto para vender
    } finally { if (prev === undefined) delete process.env.MP_ACCESS_TOKEN; else process.env.MP_ACCESS_TOKEN = prev; }
  });
});

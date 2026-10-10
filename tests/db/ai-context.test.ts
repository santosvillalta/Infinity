/**
 * Infinity AI — AI-03 (contexto da tela). O navegador manda `{tipo, id}`; o SERVIDOR relê o item com a permissão atual,
 * o modelo recebe só tipo + rótulo, o alvo efetivo aparece em toda resposta/proposta, um SKU/número escrito vale mais
 * que a tela, e "deste produto" só vira alvo quando a pergunta aponta para o item. Sem dado de cliente nas leituras.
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
import { FixtureAiProvider } from "@/integrations/ai/fixture/fixture-provider";
import { askAi, getConversation, type ChatResult } from "@/modules/ai/agent/chat.service";
import { aiEntryHref, parseContextParam, refersToScreen, resolveScreenContext } from "@/modules/ai/agent/screen-context";
import { getProposalViews } from "@/modules/ai/agent/proposals.service";

let admin: SessionUser; let pcb = ""; let pix = ""; let orderId = ""; let orderNumber = 0; let quoteId = ""; let quoteNumber = 0;
type Handler = (req: AiInterpretRequest) => unknown;
class Scripted implements AiInsightProvider {
  id = "fake"; model = "fake-1"; calls: AiInterpretRequest[] = [];
  plan: Handler = () => ({ intencao: "consulta", ferramentas: [] });
  isConfigured() { return true; }
  async interpret(req: AiInterpretRequest) {
    this.calls.push(req);
    if (req.outputName === "planejar_consulta") return this.plan(req);
    const r = (req.context as { resultados: { fonte: string; metricas: { id: string }[] }[] }).resultados[0];
    return { situacao: "respondida", resposta: `Resultado: {${r.metricas[0].id}}.`, avisos: [], faltou: [], fontes: [r.fonte] };
  }
}
const fake = new Scripted();
const ask = (u: SessionUser, question: string, context?: { tipo: string; id: string } | null, conversationId?: string) =>
  askAi(u, { question, requestKey: randomUUID(), context: context ?? null, conversationId: conversationId ?? null });
async function userWith(perms: Permission[], name = `t-${randomUUID().slice(0, 8)}`) {
  const role = await db.role.create({ data: { code: name, name, permissions: { create: (await db.permission.findMany({ where: { code: { in: perms } } })).map((p) => ({ permissionId: p.id })) } } });
  const u = await db.user.create({ data: { email: `${name}@teste.local`, passwordHash: "x", name, roles: { create: [{ roleId: role.id }] } } });
  return (await loadSessionUser(u.id))!;
}
const answered = (r: ChatResult) => { expect(r.status).toBe("answered"); return r as Extract<ChatResult, { status: "answered" }>; };

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin = (await loadSessionUser((await db.user.findUniqueOrThrow({ where: { email: env.SEED_ADMIN_EMAIL } })).id))!;
  (env as { AI_CHAT_ENABLED: boolean; AI_PROPOSALS_ENABLED: boolean }).AI_CHAT_ENABLED = true;
  (env as { AI_PROPOSALS_ENABLED: boolean }).AI_PROPOSALS_ENABLED = true;
  pcb = (await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } })).id;
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  // pedido e orçamento com DADO PESSOAL que nunca pode aparecer nas leituras
  const site = await db.salesChannel.findUniqueOrThrow({ where: { code: "site" } });
  const customer = await db.customer.create({ data: { name: "Maria Cliente Secreta", email: "maria.secreta@exemplo.com", phone: "11977776666" } });
  const o = await db.order.create({ data: { channelId: site.id, customerId: customer.id, status: "paid", paidAt: new Date(Date.now() - 86_400_000), subtotalCents: 35000, totalCents: 37000, shippingCents: 2000,
    customerSnapshot: { name: "Maria Cliente Secreta", email: "maria.secreta@exemplo.com" }, shippingAddress: { street: "Rua Secreta", number: "77" },
    items: { create: [{ productId: pcb, offerId: (await db.productOffer.findFirstOrThrow({ where: { productId: pcb } })).id, quantity: 1, baseUnits: 1, unitPriceCents: 35000, totalCents: 35000, skuSnapshot: "PCB-P39", nameSnapshot: "PCB" }] } } });
  orderId = o.id; orderNumber = Number(o.number);
  const q = await db.quote.create({ data: { name: "João Orçamento", email: "joao.orc@exemplo.com", phone: "11955554444", message: "Meu telefone é 11955554444", adminNotes: "cliente difícil", status: "in_progress", kind: "maintenance",
    items: { create: [{ description: "Diagnóstico", quantity: 1, unitPriceCents: null }] }, issues: { create: [{ issueCode: "no_image", groupCode: "image" }] } } });
  quoteId = q.id; quoteNumber = Number(q.number);
});
beforeEach(async () => { setAiProviderForTests(fake); resetBreakerForTests(); fake.calls = []; await db.aiUsageReservation.deleteMany(); });   // limite de 12 perguntas/hora por usuário
afterAll(async () => {
  setAiProviderForTests(undefined);
  (env as { AI_CHAT_ENABLED: boolean }).AI_CHAT_ENABLED = false; (env as { AI_PROPOSALS_ENABLED: boolean }).AI_PROPOSALS_ENABLED = false;
  await truncateAll();
});

describe("AI-03 — resolução do contexto no servidor", () => {
  it("parâmetro da URL: só tipo:uuid conhecido; o resto é ignorado", () => {
    expect(parseContextParam(`produto:${pcb}`)).toEqual({ tipo: "produto", id: pcb });
    for (const bad of ["produto:1", "__proto__:x", `cliente:${pcb}`, `produto:${pcb};drop`, 42, null]) expect(parseContextParam(bad)).toBeNull();
  });

  it("relê o item com a permissão ATUAL: sem acesso, inexistente ou excluído ⇒ descartado; rótulo sem dado pessoal", async () => {
    const p = await resolveScreenContext(admin, { tipo: "produto", id: pcb });
    expect(p).toMatchObject({ tipo: "produto", sku: "PCB-P39", href: `/admin/produtos/${pcb}` });
    expect(p!.label).toMatch(/SKU PCB-P39/);
    expect((await resolveScreenContext(admin, { tipo: "pedido", id: orderId }))!.label).toBe(`Pedido #${orderNumber}`);
    expect((await resolveScreenContext(admin, { tipo: "orcamento", id: quoteId }))!.label).toBe(`Orçamento #${quoteNumber} (manutenção)`);
    expect(await resolveScreenContext(admin, { tipo: "produto", id: randomUUID() })).toBeNull();
    const soEstoque = await userWith(["ai.query", "products.read"]);
    expect(await resolveScreenContext(soEstoque, { tipo: "pedido", id: orderId })).toBeNull();          // sem orders.read
    expect(aiEntryHref(soEstoque, "pedido", orderId, true)).toBeNull();
    expect(aiEntryHref(soEstoque, "produto", pcb, true)).toBe(`/admin/ia?ctx=produto:${pcb}`);
    expect(aiEntryHref(soEstoque, "produto", pcb, false)).toBeNull();                                   // IA desligada: sem botão
    expect(aiEntryHref(await userWith(["products.read"]), "produto", pcb, true)).toBeNull();            // sem ai.query
  });

  it("refersToScreen: só com referência ao item", () => {
    expect(refersToScreen(["Adicione 10 unidades deste produto"])).toBe(true);
    expect(refersToScreen(["analisa esse aqui"])).toBe(true);
    expect(refersToScreen(["Adicione 10 unidades, motivo: compra"])).toBe(false);
  });
});

describe("AI-03 — leitura com alvo", () => {
  it("'analise este produto' com contexto: o modelo recebe só tipo e rótulo; o servidor usa o produto da tela e diz isso", async () => {
    fake.plan = () => ({ intencao: "consulta", ferramentas: [{ nome: "analise_produto", argumentos: { usar_contexto: true } }] });
    const a = answered(await ask(admin, "Analise este produto", { tipo: "produto", id: pcb }));
    const planCtx = fake.calls[0].context as { contexto_da_tela?: { tipo: string; rotulo: string } };
    expect(planCtx.contexto_da_tela).toEqual({ tipo: "produto", rotulo: expect.stringMatching(/SKU PCB-P39/) });
    expect(JSON.stringify(fake.calls[0].context)).not.toContain(pcb);                                  // id nunca vai ao modelo
    expect(a.context).toMatchObject({ tipo: "produto", href: `/admin/produtos/${pcb}` });
    expect(a.results[0].metrics.find((m) => m.key === "produto")?.value).toMatch(/SKU PCB-P39/);
    expect(a.caveats.join(" ")).toMatch(/Alvo: o produto aberto na tela/);
    // histórico mostra o contexto da pergunta
    const conv = await getConversation(admin, a.conversationId!);
    expect((conv.messages[0].result as { context?: { label: string } }).context?.label).toMatch(/SKU PCB-P39/);
  });

  it("SKU escrito vale mais que a tela, e a resposta avisa que a tela foi ignorada", async () => {
    fake.plan = () => ({ intencao: "consulta", ferramentas: [{ nome: "analise_produto", argumentos: { sku: "PIX-P39-OUT", usar_contexto: true } }] });
    const a = answered(await ask(admin, "Analise o SKU PIX-P39-OUT", { tipo: "produto", id: pcb }));
    expect(a.results[0].metrics.find((m) => m.key === "produto")?.value).toMatch(/PIX-P39-OUT/);
    expect(a.caveats.join(" ")).toMatch(/O produto aberto na tela .* não foi usado/);
  });

  it("sem SKU e sem contexto ⇒ pergunta do servidor (sem 2ª chamada à IA, sem resultado inventado)", async () => {
    fake.plan = () => ({ intencao: "consulta", ferramentas: [{ nome: "analise_produto", argumentos: { usar_contexto: true } }] });
    const r = await ask(admin, "Analise este produto");
    expect(r).toMatchObject({ status: "clarify", kind: "query" });
    expect((r as { message: string }).message).toMatch(/Qual produto\?/);
    expect(fake.calls.filter((c) => c.outputName === "responder_consulta")).toHaveLength(0);
  });

  it("contexto sem permissão é DESCARTADO: nada sobre o item chega ao modelo", async () => {
    const u = await userWith(["ai.query", "products.read", "finance.read"]);
    fake.plan = () => ({ intencao: "consulta", ferramentas: [{ nome: "vendas_periodo", argumentos: {} }] });
    const a = answered(await ask(u, "Como foram as vendas?", { tipo: "pedido", id: orderId }));
    expect((fake.calls[0].context as Record<string, unknown>).contexto_da_tela).toBeUndefined();
    expect(a.context).toBeNull();
  });

  it("situação do pedido e do orçamento pelo contexto: sem nome, e-mail, telefone, endereço nem notas internas", async () => {
    fake.plan = () => ({ intencao: "consulta", ferramentas: [{ nome: "situacao_pedido", argumentos: { usar_contexto: true } }] });
    const p = answered(await ask(admin, "Como está este pedido?", { tipo: "pedido", id: orderId }));
    const m = Object.fromEntries(p.results[0].metrics.map((x) => [x.key, x.value]));
    expect(m.pedido).toBe(`#${orderNumber}`); expect(m.situacao).toBe("Pago"); expect(m.total).toMatch(/370,00/);
    fake.plan = () => ({ intencao: "consulta", ferramentas: [{ nome: "situacao_orcamento", argumentos: { usar_contexto: true } }] });
    const q = answered(await ask(admin, "Como está este orçamento?", { tipo: "orcamento", id: quoteId }));
    const mq = Object.fromEntries(q.results[0].metrics.map((x) => [x.key, x.value]));
    expect(mq.situacao).toBe("Em análise"); expect(mq.itens_sem_preco).toBe("1");
    const all = JSON.stringify([p, q, fake.calls.map((c) => c.context)]);
    expect(all).not.toMatch(/Maria|maria\.secreta|João|joao\.orc|1197777|1195555|Rua Secreta|cliente difícil/);
  });

  it("número escrito: pedido inexistente ⇒ pergunta", async () => {
    fake.plan = () => ({ intencao: "consulta", ferramentas: [{ nome: "situacao_pedido", argumentos: { numero: 999999 } }] });
    expect(await ask(admin, "Como está o pedido 999999?")).toMatchObject({ status: "clarify", kind: "query" });
  });
});

describe("AI-03 — proposta com o produto da tela", () => {
  it("'deste produto' com o produto aberto: o alvo vem da TELA e o cartão avisa para conferir", async () => {
    fake.plan = () => ({ intencao: "propor_acao", ferramentas: [], proposta: { ferramenta: "entrada_estoque", argumentos: { usar_produto_da_tela: true, quantidade: 10, motivo: "compra do fornecedor" } } });
    const r = await ask(admin, "Adicione 10 unidades deste produto, motivo: compra do fornecedor", { tipo: "produto", id: pix });
    expect(r.status).toBe("proposal");
    const v = (await getProposalViews(admin, [(r as { proposalId: string }).proposalId])).values().next().value!;
    expect(v.visible && v.targets[0].sku).toBe("PIX-P39-OUT");
    expect(v.visible && v.warnings.map((w) => w.code)).toContain("via_screen");
    await db.aiProposal.deleteMany();
  });

  it("o modelo pede o produto da tela, mas a pergunta NÃO aponta para ele ⇒ pergunta (nada preparado)", async () => {
    fake.plan = () => ({ intencao: "propor_acao", ferramentas: [], proposta: { ferramenta: "entrada_estoque", argumentos: { usar_produto_da_tela: true, quantidade: 10, motivo: "compra do fornecedor" } } });
    const r = await ask(admin, "Adicione 10 unidades, motivo: compra do fornecedor", { tipo: "produto", id: pix });
    expect(r).toMatchObject({ status: "clarify" });
    expect(await db.aiProposal.count()).toBe(0);
  });

  it("'deste produto' SEM contexto na tela ⇒ pergunta", async () => {
    fake.plan = () => ({ intencao: "propor_acao", ferramentas: [], proposta: { ferramenta: "entrada_estoque", argumentos: { usar_produto_da_tela: true, quantidade: 10, motivo: "compra do fornecedor" } } });
    expect(await ask(admin, "Adicione 10 unidades deste produto, motivo: compra do fornecedor")).toMatchObject({ status: "clarify" });
  });
});

describe("AI-03 — ponta a ponta com o simulador", () => {
  it("produto, pedido e orçamento pela tela; 'deste produto' vira proposta com alvo da tela", async () => {
    setAiProviderForTests(new FixtureAiProvider());
    const p = answered(await ask(admin, "Analise este produto.", { tipo: "produto", id: pcb }));
    expect(p.results[0].tool).toBe("analise_produto");
    const o = answered(await ask(admin, "Como está este pedido?", { tipo: "pedido", id: orderId }));
    expect(o.results[0].tool).toBe("situacao_pedido");
    const q = answered(await ask(admin, "Como está este orçamento?", { tipo: "orcamento", id: quoteId }));
    expect(q.results[0].tool).toBe("situacao_orcamento");
    const e = await ask(admin, "Adicione 5 unidades deste produto, motivo: compra do fornecedor", { tipo: "produto", id: pix });
    expect(e.status).toBe("proposal");
    await db.aiProposal.deleteMany();
  });
});

/**
 * Infinity AI — AI-02 (análise cruzada). Ferramentas de LEITURA novas contra o banco `_test`, com cenários montados
 * com eventos e vendas reais: funil/conversão, muita procura × pouca venda, onde a margem piorou, demanda na busca e
 * leituras do motor de insights. Cada caso confere números do SERVIDOR, permissões por dado, privacidade (termo de busca
 * com dado pessoal não sai) e que nada comercial é gravado. Nenhuma chamada paga: provedor falso ou o simulador.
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
import { askAi, type ChatResult } from "@/modules/ai/agent/chat.service";
import { fmtPp, getReadTool, toolsFor, type ToolOutput } from "@/modules/ai/agent/read-tools";
import { validateAnswer } from "@/modules/ai/agent/contract";

const DIA = 86_400_000;
const now = new Date();
const CUR = new Date(now.getTime() - 2 * DIA);          // dentro de "30d"
const PREV = new Date(now.getTime() - 40 * DIA);        // dentro dos 30 dias anteriores
let admin: SessionUser; let Q = ""; let P = ""; let R = ""; let S = "";

async function userWith(perms: Permission[], name = `t-${randomUUID().slice(0, 8)}`) {
  const role = await db.role.create({ data: { code: name, name, permissions: { create: (await db.permission.findMany({ where: { code: { in: perms } } })).map((p) => ({ permissionId: p.id })) } } });
  const u = await db.user.create({ data: { email: `${name}@teste.local`, passwordHash: "x", name, roles: { create: [{ roleId: role.id }] } } });
  return (await loadSessionUser(u.id))!;
}
/** Funil estrito de N sessões: as primeiras `c[k]` sessões chegam até a etapa k. */
async function funil(productId: string, c: { view: number; cart: number; checkout: number; payment: number; purchase: number }, at: Date, device = "desktop") {
  const types = [["product_view", c.view], ["add_to_cart", c.cart], ["checkout_started", c.checkout], ["payment_started", c.payment], ["purchase_completed", c.purchase]] as const;
  const sessions = Array.from({ length: c.view }, () => randomUUID());
  await db.analyticsEvent.createMany({ data: types.flatMap(([type, n]) => sessions.slice(0, n).map((s) => ({ eventId: randomUUID(), type, origin: type === "product_view" || type === "checkout_started" ? "browser" : "server", sessionId: s, productId, occurredAt: at, device, source: "direct", quantity: type === "product_view" ? null : 1 }))) });
}
async function buscas(q: string, sessions: number, results: number, clicks = 0) {
  const data = Array.from({ length: sessions }, (_, k) => {
    const sid = randomUUID(); const sc = randomUUID();
    return [{ eventId: randomUUID(), type: "search_submitted", origin: "browser", sessionId: sid, occurredAt: CUR, meta: { sc, q, n: results, v: "1" } },
      ...(k < clicks ? [{ eventId: randomUUID(), type: "search_result_clicked", origin: "browser", sessionId: sid, productId: Q, occurredAt: new Date(CUR.getTime() + 1000), meta: { sc } }] : [])];
  }).flat();
  await db.analyticsEvent.createMany({ data });
}
async function vendaMl(productId: string, at: Date, priceCents: number, costCents: number | null) {
  const ml = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } });
  const ext = `AN-${randomUUID().slice(0, 8)}`;
  await db.channelOrder.create({ data: { channelId: ml.id, externalOrderId: ext, orderedAt: at, grossCents: priceCents, importedFrom: "spreadsheet", buyerSnapshot: { name: "Comprador Teste" },
    items: { create: [{ productId, externalSku: ext, quantity: 1, baseUnits: 1, unitPriceCents: priceCents, marketplaceFeeCents: 0, shippingCostCents: 0, taxCents: 0, unitCostSnapshotCents: costCents }] } } });
}
async function commercialSnapshot() {
  const [rows] = await db.$queryRaw<{ h: string }[]>`SELECT md5(
      (SELECT COALESCE(string_agg(md5(p::text), ',' ORDER BY p.id), '') FROM products p) ||
      (SELECT COALESCE(string_agg(md5(o::text), ',' ORDER BY o.id), '') FROM orders o) ||
      (SELECT COALESCE(string_agg(md5(c::text), ',' ORDER BY c.id), '') FROM channel_orders c) ||
      (SELECT COALESCE(string_agg(md5(m::text), ',' ORDER BY m.id), '') FROM inventory_movements m) ||
      (SELECT COALESCE(string_agg(md5(x::text), ',' ORDER BY x.id), '') FROM channel_prices x) ||
      (SELECT COALESCE(string_agg(md5(a::text), ',' ORDER BY a.id), '') FROM analytics_events a) ||
      (SELECT COALESCE(string_agg(md5(s::text), ',' ORDER BY s.key), '') FROM settings s)) AS h`;
  return rows.h;
}
const run = async (u: SessionUser, name: string, args: Record<string, unknown> = {}) => {
  const t = getReadTool(name)!;
  return t.run({ user: u, now }, t.input.parse(args)) as Promise<ToolOutput>;
};
const metric = (o: ToolOutput, key: string) => o.metrics.find((m) => m.key === key)?.value;
const allText = (o: ToolOutput) => JSON.stringify(o);

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin = (await loadSessionUser((await db.user.findUniqueOrThrow({ where: { email: env.SEED_ADMIN_EMAIL } })).id))!;
  (env as { AI_CHAT_ENABLED: boolean }).AI_CHAT_ENABLED = true;
  const id = async (sku: string) => (await db.product.findUniqueOrThrow({ where: { sku } })).id;
  Q = await id("PCB-P39"); P = await id("PIX-P39-OUT"); R = await id("RCV-DH7508");
  S = (await db.product.findFirstOrThrow({ where: { id: { notIn: [Q, P, R] }, deletedAt: null }, orderBy: { sku: "asc" } })).id;
  // funil: Q tem muita procura e despenca de pagamento → compra; P converte bem nos dois períodos
  await funil(Q, { view: 60, cart: 30, checkout: 25, payment: 20, purchase: 3 }, CUR);
  await funil(P, { view: 80, cart: 60, checkout: 50, payment: 45, purchase: 40 }, CUR);
  await funil(Q, { view: 60, cart: 30, checkout: 25, payment: 20, purchase: 15 }, PREV);
  await funil(P, { view: 80, cart: 60, checkout: 50, payment: 45, purchase: 40 }, PREV);
  // compra do site sem sessão rastreada (recusa de rastreio)
  const site = await db.salesChannel.findUniqueOrThrow({ where: { code: "site" } });
  const customer = await db.customer.create({ data: { name: "Cliente Analise", email: `an-${randomUUID()}@teste.local` } });
  const order = await db.order.create({ data: { channelId: site.id, customerId: customer.id, subtotalCents: 50, totalCents: 50, customerSnapshot: {}, shippingAddress: {} } });
  await db.analyticsEvent.create({ data: { eventId: randomUUID(), type: "purchase_completed", origin: "server", sessionId: null, productId: P, orderId: order.id, occurredAt: CUR, quantity: 1 } });
  // margem: R perde preço (200 → 160) com o mesmo custo; Q mantém; S vende sem custo no período atual
  await vendaMl(R, PREV, 20000, 10000); await vendaMl(R, CUR, 16000, 10000);
  await vendaMl(Q, PREV, 35000, 10000); await vendaMl(Q, CUR, 35000, 10000);
  await vendaMl(S, PREV, 5000, 2000); await vendaMl(S, CUR, 5000, null);
  // busca: um termo sempre sem resultado, um com resultado e cliques, e um termo com DADO PESSOAL (não pode sair)
  await buscas("placa p10 outdoor", 5, 0); await buscas("pcb p39", 4, 6, 3); await buscas("joao.silva@exemplo.com", 3, 0);
});
beforeEach(() => { resetBreakerForTests(); });
afterAll(async () => { setAiProviderForTests(undefined); (env as { AI_CHAT_ENABLED: boolean }).AI_CHAT_ENABLED = false; await truncateAll(); });

describe("AI-02 — funil de conversão (ONDE a conversão mudou)", () => {
  it("conversão atual × anterior, etapa que mais piorou, dispositivo e compras sem rastreio — números do servidor", async () => {
    const o = await run(admin, "funil_de_conversao", { periodo: "30d" });
    expect(metric(o, "sessoes")).toBe("140");
    expect(metric(o, "conversao")).toBe("30,7%");                    // 43/140
    expect(metric(o, "conversao_anterior")).toBe("39,3%");           // 55/140
    expect(metric(o, "variacao_conversao")).toBe("−8,6 p.p.");
    expect(metric(o, "etapa_que_mais_piorou")).toBe("Iniciou pagamento → Comprou: 84,6% → 66,2% (−18,5 p.p.)");
    expect(metric(o, "compras_sem_rastreio")).toBe("1");
    expect(metric(o, "conversao_desktop")).toMatch(/^30,7% \(antes 39,3%; 140 × 140 sessões\)$/);
    expect(metric(o, "conversao_mobile")).toBeUndefined();          // sem sessões no celular: não inventa linha
    expect(o.caveats.join(" ")).toMatch(/sem sessão rastreada/);
    expect(o.notes.join(" ")).toMatch(/não prova o motivo/);
    expect(o.table?.rows.at(-1)).toEqual(["Comprou", "43", "66,2%", "55", "84,6%", "−18,5 p.p."]);
  });

  it("amostra pequena vira aviso (não conclusão)", async () => {
    const o = await run(admin, "funil_de_conversao", { periodo: "7d" });   // período anterior de 7d não tem eventos
    expect(o.caveats.join(" ")).toMatch(/Amostra pequena/);
    expect(metric(o, "variacao_conversao")).toBe("sem base de comparação");
  });

  it("fmtPp: pontos percentuais com sinal; sem base → null", () => {
    expect(fmtPp(0.4, 0.62)).toBe("−22,0 p.p."); expect(fmtPp(0.5, 0.25)).toBe("+25,0 p.p."); expect(fmtPp(0.3, 0.3)).toBe("0,0 p.p."); expect(fmtPp(null, 0.2)).toBeNull();
  });
});

describe("AI-02 — muita procura, pouca venda (mesma regra do motor de insights)", () => {
  it("Q aparece (60 sessões, conversão 5% < metade da média); P não; estoque e vendas cruzados", async () => {
    const o = await run(admin, "procura_sem_venda", { periodo: "30d" });
    expect(metric(o, "produtos")).toBe("1");
    expect(metric(o, "conversao_site")).toBe("30,7%");
    const row = o.table!.rows[0];
    expect(row[0]).toBe("PCB-P39");
    expect(row.slice(2, 5)).toEqual(["60", "30 (50,0%)", "5,0%"]);
    expect(row[5]).toBe("1");                                         // unidade vendida no Mercado Livre (todos os canais)
    expect(o.table!.rows.some((r) => r[0] === "PIX-P39-OUT")).toBe(false);
  });
});

describe("AI-02 — onde a margem piorou (decomposição por unidade)", () => {
  it("R piorou por PREÇO (custo igual); Q comparável sem piora; S sem custo fica fora e é contado", async () => {
    const o = await run(admin, "variacao_de_margem", { periodo: "30d" });
    expect(metric(o, "produtos_com_piora")).toBe("1");
    expect(metric(o, "produtos_comparados")).toBe("2");
    expect(metric(o, "produtos_sem_custo")).toBe("1");
    expect(metric(o, "margem")).toMatch(/indisponível/);            // S sem custo no período atual: margem geral não é inventada
    const row = o.table!.rows[0];
    expect(row[0]).toBe("RCV-DH7508");
    expect(row[4]).toMatch(/^R\$\s200,00 → R\$\s160,00$/);           // formatBRL usa espaço não separável
    expect(row[5]).toMatch(/^R\$\s100,00 → R\$\s100,00$/);
    expect(row[8]).toMatch(/^preço médio −20,0%$/);
    expect(metric(o, "maior_piora")).toMatch(/preço médio −20,0%/);
    expect(o.caveats.join(" ")).toMatch(/Custo ausente não é zero/);
  });

  it("exige custo: sem costs.read a ferramenta nem é oferecida (e é recusada se o modelo pedir)", async () => {
    const semCusto = await userWith(["ai.query", "finance.read"]);
    const names = toolsFor(semCusto).map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["funil_de_conversao", "demanda_de_busca", "insights_do_periodo"]));
    expect(names).not.toContain("variacao_de_margem");
    expect(names).not.toContain("procura_sem_venda");                // exige também products.read (estoque)
    const fake: AiInsightProvider = { id: "fake", model: "f", isConfigured: () => true,
      interpret: async (req: AiInterpretRequest) => (req.outputName === "planejar_consulta"
        ? { intencao: "consulta", ferramentas: [{ nome: "variacao_de_margem", argumentos: {} }, { nome: "funil_de_conversao", argumentos: {} }] }
        : { situacao: "respondida", resposta: "Conversão do site: {F1.conversao}.", avisos: [], faltou: [], fontes: ["F1"] }) };
    setAiProviderForTests(fake);
    const r = await askAi(semCusto, { question: "Onde a margem piorou e como foi a conversão?", requestKey: randomUUID() });
    expect(r.status).toBe("answered");
    const a = r as Extract<ChatResult, { status: "answered" }>;
    expect(a.rejected).toEqual([{ tool: "variacao_de_margem", reason: "forbidden" }]);
    expect(a.results.map((x) => x.tool)).toEqual(["funil_de_conversao"]);
  });
});

describe("AI-02 — demanda na busca (termo do cliente é dado)", () => {
  it("totais, termo sem resultado mais frequente e termo com DADO PESSOAL omitido", async () => {
    const o = await run(admin, "demanda_de_busca", { periodo: "30d" });
    expect(metric(o, "buscas")).toBe("12");
    expect(metric(o, "termo_sem_resultado_mais_frequente")).toBe("\"placa p10 outdoor\" (5 sessões)");
    expect(metric(o, "taxa_de_clique")).toBe("75,0%");                // 3 cliques em 4 buscas com resultado
    expect(allText(o)).not.toMatch(/joao|exemplo\.com/);
    expect(o.caveats.join(" ")).toMatch(/dado pessoal foram omitidos/);
  });
});

describe("AI-02 — leituras do motor de insights", () => {
  it("lista o 'alto interesse, baixa conversão' de Q com severidade e confiança", async () => {
    const o = await run(admin, "insights_do_periodo", { periodo: "30d" });
    expect(Number(metric(o, "total"))).toBeGreaterThanOrEqual(1);
    expect(o.table!.rows.some((r) => r[0] === "Alto interesse, baixa conversão" && r[4] === "PCB-P39")).toBe(true);
  });
});

describe("AI-02 — ponta a ponta com o simulador (sem rede) e sem escrita", () => {
  it("as três perguntas do dono chegam às ferramentas certas e a resposta só cita números do servidor", async () => {
    setAiProviderForTests(new FixtureAiProvider());
    const before = await commercialSnapshot();
    const cases: [string, string, RegExp][] = [
      ["Por que a conversão do site mudou nos últimos 30 dias?", "funil_de_conversao", /30,7%/],
      ["Quais produtos têm boa procura e pouca venda?", "procura_sem_venda", /^1$/],
      ["Onde a margem piorou nos últimos 30 dias?", "variacao_de_margem", /preço médio −20,0%/],
      ["O que as pessoas mais procuram na busca do site?", "demanda_de_busca", /^12$/],
      ["O que merece atenção segundo os insights?", "insights_do_periodo", /\d/],
    ];
    for (const [q, tool, value] of cases) {
      const r = await askAi(admin, { question: q, requestKey: randomUUID() });
      expect(r.status, q).toBe("answered");
      const a = r as Extract<ChatResult, { status: "answered" }>;
      expect(a.results[0].tool, q).toBe(tool);
      const refs = a.answer.resposta.filter((s) => s.t === "ref").map((s) => (s as { value: string }).value);
      expect(refs.some((v) => value.test(v)), `${q} → ${refs.join(" | ")}`).toBe(true);
    }
    expect(await commercialSnapshot()).toBe(before);
  });

  it("validação: número de conversão associado a OUTRO indicador é recusado", () => {
    const known = { sources: new Map([["F1", { metrics: [{ key: "conversao", label: "Conversão do site", value: "30,7%", kind: "percent" as const, family: "conversao" as const }], periodLabel: null, channel: null }]]) };
    expect(validateAnswer({ situacao: "respondida", resposta: "Pedidos: {F1.conversao}.", avisos: [], faltou: [], fontes: ["F1"] }, known)).toMatchObject({ ok: false, reason: "indicator_mismatch" });
    expect(validateAnswer({ situacao: "respondida", resposta: "A conversão do site ficou em {F1.conversao}.", avisos: [], faltou: [], fontes: ["F1"] }, known)).toMatchObject({ ok: true });
  });
});

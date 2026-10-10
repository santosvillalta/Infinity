/**
 * Infinity AI — Bloco 1, correções da revisão do PR #19 (banco `_test`; provedores de TESTE). Cada caso reproduz um
 * defeito encontrado na revisão e falharia no HEAD revisado (4478eae):
 *  1. autorização revogada DURANTE o preparo (barreira real: a leitura de `products` fica presa num LOCK do teste)
 *     não pode resultar em prévia entregue nem em proposta utilizável sob a autorização antiga — no chat e ao preparar
 *     de novo;
 *  2. argumentos do modelo são NÃO confiáveis: quantidade, motivo, SKU, percentual e margem mínima precisam ter
 *     evidência no que o próprio usuário escreveu (conversa autorizada); divergência ⇒ esclarecimento, nunca proposta;
 *  3. cancelamento concorrente/repetido: uma transição e um evento.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { env } from "@config/env";
import type { Permission } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { loadSessionUser } from "@/modules/auth/session-user";
import { setAiProviderForTests } from "@/modules/ai/provider";
import type { AiInterpretRequest } from "@/modules/ai/ports/ai-insight-provider";
import { FixtureAiProvider } from "@/integrations/ai/fixture/fixture-provider";
import { resetBreakerForTests } from "@/modules/ai/circuit-breaker";
import { askAi, type ChatResult } from "@/modules/ai/agent/chat.service";
import { cancelProposal, reprepareProposal } from "@/modules/ai/agent/proposals.service";
import { dateToLocal, fmtLocal } from "@/modules/ai/agent/proposal-model";

class Controlled extends FixtureAiProvider {
  override?: (req: AiInterpretRequest) => unknown;
  async interpret(req: AiInterpretRequest) { return this.override && req.outputName === "planejar_consulta" ? this.override(req) : super.interpret(req); }
}
const fx = new Controlled();
const ask = (u: SessionUser, question: string, conversationId: string | null = null) => askAi(u, { question, requestKey: randomUUID(), conversationId });
const plan = (ferramenta: string, argumentos: Record<string, unknown>) => { fx.override = () => ({ intencao: "propor_acao", ferramentas: [], proposta: { ferramenta, argumentos } }); };
type Prop = Extract<ChatResult, { status: "proposal" }>;
const local = (d: Date) => fmtLocal(dateToLocal(d));
const inDays = (n: number, hh = 0, mm = 0) => { const l = dateToLocal(new Date(Date.now() + n * 86_400_000)); return new Date(`${l.slice(0, 10)}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00-03:00`); };

async function userWith(perms: Permission[]) {
  const name = `rv-${randomUUID().slice(0, 8)}`;
  const role = await db.role.create({ data: { code: name, name, permissions: { create: (await db.permission.findMany({ where: { code: { in: perms } } })).map((p) => ({ permissionId: p.id })) } } });
  const u = await db.user.create({ data: { email: `${name}@teste.local`, passwordHash: "x", name, roles: { create: [{ roleId: role.id }] } } });
  return (await loadSessionUser(u.id))!;
}
const revoke = (u: SessionUser, code: Permission) => db.rolePermission.deleteMany({ where: { role: { code: u.roles[0] }, permission: { code } } });

/** Barreira REAL no banco: segura um LOCK exclusivo numa tabela até `release()`; `blocked()` espera alguém travar nela. */
async function hold(table: string) {
  let open!: () => void; const gate = new Promise<void>((r) => { open = r; });
  let ready!: () => void; const locked = new Promise<void>((r) => { ready = r; });
  const tx = db.$transaction(async (t) => { await t.$executeRawUnsafe(`LOCK TABLE "${table}" IN ACCESS EXCLUSIVE MODE`); ready(); await gate; }, { timeout: 60_000, maxWait: 10_000 });
  await locked;
  return {
    async blocked() {
      for (let i = 0; i < 300; i++) {
        const [r] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_locks l JOIN pg_class c ON c.oid = l.relation WHERE c.relname = ${table} AND NOT l.granted`;
        if (r.n > 0) return; await new Promise((ok) => setTimeout(ok, 50));
      }
      throw new Error(`ninguém esperou o lock de ${table}`);
    },
    async release() { open(); await tx; },
  };
}
const usable = (userId: string) => db.aiProposal.count({ where: { userId, status: "awaiting_confirmation" } });

let siteId = ""; const ids: Record<string, string> = {};
beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  (env as { AI_CHAT_ENABLED: boolean }).AI_CHAT_ENABLED = true;
  (env as { AI_PROPOSALS_ENABLED: boolean }).AI_PROPOSALS_ENABLED = true;
  siteId = (await db.salesChannel.findUniqueOrThrow({ where: { code: "site" } })).id;
  for (const sku of ["PCB-P39", "RCV-DH7508", "RCV-MRV412"]) ids[sku] = (await db.product.findUniqueOrThrow({ where: { sku } })).id;
  for (const [sku, cents] of [["PCB-P39", 30_000], ["RCV-DH7508", 12_000]] as const) {
    const offer = await db.productOffer.findFirstOrThrow({ where: { productId: ids[sku], isDefault: true } });
    await db.channelPrice.create({ data: { channelId: siteId, productId: ids[sku], offerId: offer.id, regularPriceCents: cents } });
  }
  await db.inventoryMovement.create({ data: { productId: ids["RCV-DH7508"], type: "in_", quantity: 7, note: "teste" } });
}, 180_000);
beforeEach(() => { setAiProviderForTests(fx); resetBreakerForTests(); fx.override = undefined; });
afterEach(async () => { await db.aiProposal.deleteMany(); await db.aiChatRequest.deleteMany(); await db.aiConversation.deleteMany(); await db.aiUsageReservation.deleteMany(); });
afterAll(() => { setAiProviderForTests(undefined); (env as { AI_CHAT_ENABLED: boolean }).AI_CHAT_ENABLED = false; (env as { AI_PROPOSALS_ENABLED: boolean }).AI_PROPOSALS_ENABLED = false; });

// ==================================================================================================== 1. AUTORIZAÇÃO
describe("1 — autorização revogada DURANTE o preparo", () => {
  const STOCK: Permission[] = ["ai.query", "ai.propose.inventory", "products.read"];
  const PROMO: Permission[] = ["ai.query", "ai.propose.promotions", "products.read", "products.write", "costs.read"];
  const ENTRY = "Adicione 2 unidades do SKU RCV-DH7508 ao estoque, motivo: compra";

  async function duringPrepare(u: SessionUser, question: string, change: () => Promise<unknown>) {
    const lock = await hold("products");
    const p = ask(u, question);
    try { await lock.blocked(); await change(); } finally { await lock.release(); }
    return p;
  }
  const delivered = (r: ChatResult) => r.status === "proposal" && !!r.proposal && r.proposal.visible;

  it("chat: perde a permissão de PROPOSTA no meio ⇒ nada entregue e nada utilizável", async () => {
    const u = await userWith(STOCK);
    const r = await duringPrepare(u, ENTRY, () => revoke(u, "ai.propose.inventory"));
    expect(delivered(r), JSON.stringify(r).slice(0, 300)).toBe(false);
    expect(JSON.stringify(r)).not.toContain("Em estoque (físico)");
    expect(await usable(u.id)).toBe(0);
  });

  it("chat: perde costs.read no meio de uma promoção com margem ⇒ a margem calculada com a permissão antiga não é entregue", async () => {
    const u = await userWith(PROMO);
    const s = inDays(2); const e = inDays(4, 23, 59);
    const r = await duringPrepare(u, `Crie uma promoção de 8% no SKU PCB-P39 de ${local(s)} até ${local(e)}, com margem mínima de 10%`, () => revoke(u, "costs.read"));
    expect(delivered(r)).toBe(false);
    expect(JSON.stringify(r)).not.toMatch(/Margem estimada|margem estimada/);
    expect(await usable(u.id)).toBe(0);
  });

  it("chat: usuário DESATIVADO no meio ⇒ nada entregue e nada utilizável", async () => {
    const u = await userWith(STOCK);
    const r = await duringPrepare(u, ENTRY, () => db.user.update({ where: { id: u.id }, data: { isActive: false } }));
    expect(delivered(r)).toBe(false);
    expect(await usable(u.id)).toBe(0);
  });

  it("preparar de novo: permissão revogada no meio ⇒ nenhuma nova proposta utilizável e nada entregue", async () => {
    const u = await userWith(STOCK);
    const first = await ask(u, ENTRY) as Prop;
    expect(first.status).toBe("proposal");
    await cancelProposal(u, { proposalId: first.proposalId });
    const lock = await hold("products");
    const p = reprepareProposal(u, { proposalId: first.proposalId, requestKey: randomUUID() });
    try { await lock.blocked(); await revoke(u, "ai.propose.inventory"); } finally { await lock.release(); }
    const r = await p;
    expect(r.kind).not.toBe("proposal");
    expect(await usable(u.id)).toBe(0);
  });
});

// ==================================================================================================== 2. FIDELIDADE
describe("2 — argumentos do modelo precisam de evidência no pedido do usuário", () => {
  const clarified = async (r: ChatResult) => { expect(r.status, JSON.stringify(r).slice(0, 300)).toBe("clarify"); expect(await db.aiProposal.count()).toBe(0); };
  let admin: SessionUser;
  beforeAll(async () => { admin = (await loadSessionUser((await db.user.findUniqueOrThrow({ where: { email: env.SEED_ADMIN_EMAIL } })).id))!; });

  it("usuário pede 10 unidades, modelo devolve 100", async () => {
    plan("entrada_estoque", { sku: "RCV-DH7508", quantidade: 100, motivo: "compra do fornecedor" });
    await clarified(await ask(admin, "Adicione 10 unidades do SKU RCV-DH7508 ao estoque, motivo: compra do fornecedor"));
  });
  it("usuário não informa motivo, modelo inventa", async () => {
    plan("entrada_estoque", { sku: "RCV-DH7508", quantidade: 10, motivo: "reposição de estoque" });
    const r = await ask(admin, "Adicione 10 unidades do SKU RCV-DH7508 ao estoque");
    await clarified(r); expect((r as { message: string }).message).toMatch(/motivo/);
  });
  it("modelo troca o SKU", async () => {
    plan("entrada_estoque", { sku: "RCV-MRV412", quantidade: 10, motivo: "compra" });
    await clarified(await ask(admin, "Adicione 10 unidades do SKU RCV-DH7508 ao estoque, motivo: compra"));
  });
  it("modelo troca o percentual", async () => {
    const s = inDays(2); const e = inDays(4, 23, 59);
    plan("promocao", { percentual: 18, skus: ["PCB-P39"], inicio: dateToLocal(s), fim: dateToLocal(e) });
    await clarified(await ask(admin, `Crie uma promoção de 8% no SKU PCB-P39 de ${local(s)} até ${local(e)}`));
  });
  it("usuário pede margem mínima de 25% e o modelo OMITE o campo", async () => {
    const s = inDays(2); const e = inDays(4, 23, 59);
    plan("promocao", { percentual: 8, skus: ["PCB-P39"], inicio: dateToLocal(s), fim: dateToLocal(e) });
    await clarified(await ask(admin, `Crie uma promoção de 8% no SKU PCB-P39 de ${local(s)} até ${local(e)}, mantendo margem mínima de 25%`));
  });
  it("modelo REDUZ a margem mínima pedida", async () => {
    const s = inDays(2); const e = inDays(4, 23, 59);
    plan("promocao", { percentual: 8, skus: ["PCB-P39"], inicio: dateToLocal(s), fim: dateToLocal(e), margem_minima: 15 });
    await clarified(await ask(admin, `Crie uma promoção de 8% no SKU PCB-P39 de ${local(s)} até ${local(e)}, mantendo margem mínima de 25%`));
  });
  it("modelo inventa nome/SKU de rascunho que o usuário não escreveu", async () => {
    plan("rascunho_produto", { nome: "Fonte 12V 30A", sku: "FNT-12V30A" });
    await clarified(await ask(admin, 'Prepare o cadastro do produto "Fonte 5V 40A" SKU FNT-5V40A'));
  });
  it("follow-up LEGÍTIMO completa o dado que faltava (evidência na conversa autorizada)", async () => {
    const c = await ask(admin, "Adicione 4 unidades do SKU RCV-DH7508 ao estoque");
    expect(c.status).toBe("clarify");
    const r = await ask(admin, "motivo: compra do fornecedor", c.conversationId!) as Prop;
    expect(r.status).toBe("proposal");
    expect(r.proposal && r.proposal.visible && r.proposal.preview.facts.find((f) => f.label === "Entrada proposta")?.value).toBe("+4 unidade(s)");
  });
  it("dado de uma interação que o usuário NÃO pode mais ver (permissões mudaram) não serve de evidência", async () => {
    const u = await userWith(["ai.query", "ai.propose.inventory", "products.read", "finance.read"]);
    const c = await ask(u, "Adicione 4 unidades do SKU RCV-DH7508 ao estoque");          // pedido sem motivo
    expect(c.status).toBe("clarify");
    await revoke(u, "finance.read");                                                       // muda a impressão de permissões
    const fresh = (await loadSessionUser(u.id))!;
    plan("entrada_estoque", { sku: "RCV-DH7508", quantidade: 4, motivo: "compra" });       // a quantidade/SKU só estavam na interação oculta
    await clarified(await ask(fresh, "motivo: compra", c.conversationId!));
  });
});

// ==================================================================================================== 2b. OPERAÇÃO ATUAL
/**
 * Segunda revisão do PR #19 (HEAD 3a1a815): um valor PRESENTE no texto não é um valor AUTORIZADO para esta operação.
 * A pergunta atual manda; o histórico só completa campos que faltam numa continuação da MESMA operação pendente
 * (esclarecimentos imediatamente anteriores da mesma ferramenta) — nunca vem de operação encerrada ou diferente.
 */
describe("2b — parâmetros vinculados à operação ATUAL", () => {
  let admin: SessionUser;
  beforeAll(async () => { admin = (await loadSessionUser((await db.user.findUniqueOrThrow({ where: { email: env.SEED_ADMIN_EMAIL } })).id))!; });
  const noNewProposal = async (r: ChatResult, before: number) => { expect(r.status, JSON.stringify(r).slice(0, 300)).toBe("clarify"); expect(await db.aiProposal.count()).toBe(before); };
  const entry = (sku: string, quantidade: unknown, motivo: string) => plan("entrada_estoque", { sku, quantidade, motivo });
  const fact = (r: ChatResult, label: string) => { const p = r as Prop; expect(p.status, JSON.stringify(r).slice(0, 300)).toBe("proposal"); return p.proposal && p.proposal.visible ? p.proposal.preview.facts.find((f) => f.label === label)?.value : undefined; };

  it("dois números na mesma pergunta: vale a quantidade pedida na frase da operação, não a contextual", async () => {
    const q = "O fornecedor enviou 100 unidades. Adicione somente 10 unidades do SKU RCV-DH7508 ao estoque, motivo: compra.";
    entry("RCV-DH7508", 100, "compra");
    await noNewProposal(await ask(admin, q), 0);
    entry("RCV-DH7508", 10, "compra");
    expect(fact(await ask(admin, q), "Entrada proposta")).toBe("+10 unidade(s)");
  });

  it("número NEGADO ou citado como EXEMPLO não autoriza a entrada", async () => {
    entry("RCV-DH7508", 100, "compra");
    await noNewProposal(await ask(admin, "Adicione 10 unidades, não 100, do SKU RCV-DH7508 ao estoque, motivo: compra"), 0);
    entry("RCV-DH7508", 100, "compra");
    await noNewProposal(await ask(admin, "Quero dar entrada no estoque do SKU RCV-DH7508 (por exemplo 100 unidades), motivo: compra"), 0);
  });

  it("quantidade de uma operação ANTERIOR (já encerrada) não valida a atual", async () => {
    const first = await ask(admin, "Adicione 100 unidades do SKU RCV-DH7508 ao estoque, motivo: compra");
    expect(fact(first, "Entrada proposta")).toBe("+100 unidade(s)");
    entry("RCV-DH7508", 100, "compra");
    await noNewProposal(await ask(admin, "Adicione 10 unidades do SKU RCV-DH7508 ao estoque, motivo: compra", first.conversationId!), 1);
  });

  it("SKU anterior não substitui o SKU atual", async () => {
    const first = await ask(admin, "Adicione 5 unidades do SKU RCV-MRV412 ao estoque, motivo: compra");
    expect(first.status).toBe("proposal");
    entry("RCV-MRV412", 3, "compra");
    await noNewProposal(await ask(admin, "Adicione 3 unidades do SKU RCV-DH7508 ao estoque, motivo: compra", first.conversationId!), 1);
  });

  it("motivo anterior não substitui o motivo atual", async () => {
    const first = await ask(admin, "Adicione 5 unidades do SKU RCV-DH7508 ao estoque, motivo: devolução de cliente");
    expect(first.status).toBe("proposal");
    entry("RCV-DH7508", 3, "devolução de cliente");
    await noNewProposal(await ask(admin, "Adicione 3 unidades do SKU RCV-DH7508 ao estoque, motivo: compra", first.conversationId!), 1);
  });

  it("margem anterior de 15% não passa quando o pedido atual exige 25%", async () => {
    const s = inDays(2); const e = inDays(4, 23, 59);
    const first = await ask(admin, `Crie uma promoção de 8% no SKU PCB-P39 de ${local(s)} até ${local(e)}, com margem mínima de 15%`);
    expect(first.status).toBe("proposal");
    plan("promocao", { percentual: 8, skus: ["PCB-P39"], inicio: dateToLocal(s), fim: dateToLocal(e), margem_minima: 15 });
    await noNewProposal(await ask(admin, `Crie uma promoção de 8% no SKU PCB-P39 de ${local(s)} até ${local(e)}, com margem mínima de 25%`, first.conversationId!), 1);
  });

  it("desconto e período de uma operação anterior não substituem os atuais", async () => {
    const s = inDays(2); const e = inDays(4, 23, 59); const s2 = inDays(6); const e2 = inDays(8, 23, 59);
    const first = await ask(admin, `Crie uma promoção de 8% no SKU PCB-P39 de ${local(s)} até ${local(e)}`);
    expect(first.status).toBe("proposal");
    plan("promocao", { percentual: 8, skus: ["PCB-P39"], inicio: dateToLocal(s2), fim: dateToLocal(e2) });
    await noNewProposal(await ask(admin, `Crie uma promoção de 12% no SKU PCB-P39 de ${local(s2)} até ${local(e2)}`, first.conversationId!), 1);
    plan("promocao", { percentual: 12, skus: ["PCB-P39"], inicio: dateToLocal(s), fim: dateToLocal(e) });
    await noNewProposal(await ask(admin, `Crie uma promoção de 12% no SKU PCB-P39 de ${local(s2)} até ${local(e2)}`, first.conversationId!), 1);
  });

  // ---- o que precisa CONTINUAR funcionando
  it("follow-up legítimo que completa SÓ o motivo", async () => {
    const c = await ask(admin, "Adicione 4 unidades do SKU RCV-DH7508 ao estoque");
    expect(c.status).toBe("clarify");
    expect(fact(await ask(admin, "motivo: compra do fornecedor", c.conversationId!), "Entrada proposta")).toBe("+4 unidade(s)");
  });

  it("alteração EXPLÍCITA pelo usuário no follow-up vale; o número antigo, não", async () => {
    const c = await ask(admin, "Adicione 4 unidades do SKU RCV-DH7508 ao estoque");
    expect(c.status).toBe("clarify");
    entry("RCV-DH7508", 4, "compra");
    await noNewProposal(await ask(admin, "na verdade são 6 unidades, motivo: compra", c.conversationId!), 0);
    entry("RCV-DH7508", 6, "compra");
    expect(fact(await ask(admin, "na verdade são 6 unidades, motivo: compra", c.conversationId!), "Entrada proposta")).toBe("+6 unidade(s)");
  });

  it("nova operação na mesma conversa usa os próprios dados", async () => {
    const first = await ask(admin, "Adicione 5 unidades do SKU RCV-DH7508 ao estoque, motivo: compra");
    expect(first.status).toBe("proposal");
    const r = await ask(admin, "Adicione 7 unidades do SKU RCV-MRV412 ao estoque, motivo: devolução ao estoque", first.conversationId!);
    expect(fact(r, "Entrada proposta")).toBe("+7 unidade(s)");
    expect(fact(r, "SKU")).toBe("RCV-MRV412");
    expect(fact(r, "Motivo")).toBe("devolução ao estoque");
  });

  it('"Nova conversa" não herda parâmetros da anterior', async () => {
    const c = await ask(admin, "Adicione 4 unidades do SKU RCV-DH7508 ao estoque");
    expect(c.status).toBe("clarify");
    entry("RCV-DH7508", 4, "compra");
    await noNewProposal(await ask(admin, "motivo: compra", null), 0);
  });

  it("parâmetros gravados e prévia mostrada são coerentes entre si", async () => {
    const r = await ask(admin, "Adicione 12 unidades do SKU RCV-DH7508 ao estoque, motivo: compra") as Prop;
    const row = await db.aiProposal.findUniqueOrThrow({ where: { id: r.proposalId } });
    const params = row.params as { sku: string; quantidade: number; motivo: string };
    const v = r.proposal!; expect(v.visible).toBe(true);
    if (!v.visible) return;
    expect(params).toMatchObject({ sku: "RCV-DH7508", quantidade: 12, motivo: "compra" });
    expect(v.preview.facts.find((f) => f.label === "Entrada proposta")?.value).toBe(`+${params.quantidade} unidade(s)`);
    const row0 = v.preview.table!.rows[0]; expect(Number(row0[2]) - Number(row0[1])).toBe(params.quantidade);
    const s = inDays(2); const e = inDays(4, 23, 59);
    const p = await ask(admin, `Crie uma promoção de 9% no SKU PCB-P39 de ${local(s)} até ${local(e)}`) as Prop;
    const prow = await db.aiProposal.findUniqueOrThrow({ where: { id: p.proposalId } });
    expect(prow.params).toMatchObject({ percentual: 9, skus: ["PCB-P39"], inicio: dateToLocal(s), fim: dateToLocal(e) });
    expect(p.proposal && p.proposal.visible && p.proposal.preview.summary).toBe(`Promoção de 9% em 1 produto(s), de ${local(s)} até ${local(e)} (horário de Brasília).`);
  });
});

// ==================================================================================================== 3. CANCELAMENTO
describe("3 — cancelamento concorrente e repetido", () => {
  it("duas chamadas simultâneas ⇒ UMA transição e UM evento; repetir devolve o estado atual sem duplicar", async () => {
    const admin = (await loadSessionUser((await db.user.findUniqueOrThrow({ where: { email: env.SEED_ADMIN_EMAIL } })).id))!;
    const r = await ask(admin, "Adicione 2 unidades do SKU RCV-DH7508 ao estoque, motivo: compra") as Prop;
    expect(r.status).toBe("proposal");
    const [a, b] = await Promise.all([cancelProposal(admin, { proposalId: r.proposalId }), cancelProposal(admin, { proposalId: r.proposalId })]);
    for (const v of [a, b, await cancelProposal(admin, { proposalId: r.proposalId })]) expect(v).toMatchObject({ visible: true, status: "cancelled" });
    expect(await db.auditLog.count({ where: { action: "ai.proposal.cancelled", entityId: r.proposalId } })).toBe(1);
  });
});

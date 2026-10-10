/**
 * Infinity AI — AI-06: PROMOÇÃO e PREÇO executados com confirmação (banco `_test`, provedor falso). Prova:
 *  - a promoção publicada é EXATAMENTE a da prévia do domínio (mesma impressão), com marca idempotente e auditoria;
 *  - teto de 30% (decisão do dono) e ciências da central (margem abaixo do mínimo) exigidas no clique;
 *  - escritores de preço/custo/promoção serializam na trava do produto (§7.1): mudança antes ⇒ "mudou"; mudança
 *    concorrente durante a transação ⇒ espera e aplica DEPOIS;
 *  - preço: só o regular muda; abaixo do custo e corte acima de 30% bloqueiam; valor tem de estar escrito; opção ambígua
 *    vira pergunta; custo alterado depois da prévia ⇒ "mudou".
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { env } from "@config/env";
import type { SessionUser } from "@/modules/auth/rbac";
import { loadSessionUser } from "@/modules/auth/session-user";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { setProductCost } from "@/modules/costs/costs.service";
import { previewPromotion, savePromotion } from "@/modules/promotions/promotions.service";
import { setAiProviderForTests } from "@/modules/ai/provider";
import { resetBreakerForTests } from "@/modules/ai/circuit-breaker";
import type { AiInsightProvider, AiInterpretRequest } from "@/modules/ai/ports/ai-insight-provider";
import { askAi, type ChatResult } from "@/modules/ai/agent/chat.service";
import { getProposalView, type ProposalView } from "@/modules/ai/agent/proposals.service";
import { dateToLocal, fmtLocal } from "@/modules/ai/agent/proposal-model";
import { confirmProposal, setExecutorHooksForTests } from "@/modules/ai/actions/executor";

type Plan = { ferramenta: string; argumentos: Record<string, unknown> };
class Scripted implements AiInsightProvider {
  id = "fake"; model = "fake-1"; next: Plan | null = null;
  isConfigured() { return true; }
  async interpret(req: AiInterpretRequest) {
    if (req.outputName === "planejar_consulta") return this.next ? { intencao: "propor_acao", ferramentas: [], proposta: this.next } : { intencao: "pedido_de_alteracao", ferramentas: [] };
    return { situacao: "dados_insuficientes", resposta: "Sem dados.", avisos: [], faltou: [], fontes: [] };
  }
}
const fake = new Scripted();
let admin: SessionUser; let pcb = ""; let rcv = ""; let pcbOffer = ""; let rcvOffer = "";
const flags = env as { AI_CHAT_ENABLED: boolean; AI_PROPOSALS_ENABLED: boolean; AI_ACTIONS_ENABLED: boolean };
type Visible = Extract<ProposalView, { visible: true }>;

async function ask(question: string, plan: Plan | null) {
  fake.next = plan;
  return askAi(admin, { question, requestKey: randomUUID() });
}
async function propose(question: string, plan: Plan) {
  const r = await ask(question, plan);
  expect(r.status, JSON.stringify(r)).toBe("proposal");
  return (await getProposalView(admin, (r as Extract<ChatResult, { status: "proposal" }>).proposalId)) as Visible;
}
const confirm = (v: Visible, acks: string[] = v.execution.requiredAcks.map((a) => a.code)) => confirmProposal(admin, { proposalId: v.id, fingerprint: v.fingerprint, acks });
/** datas futuras como o usuário escreveria (dd/mm/aaaa hh:mm) e como o modelo copiaria (AAAA-MM-DDTHH:mm) */
const day = (d: number, hhmm: string) => { const l = dateToLocal(new Date(Date.now() + d * 86_400_000)); return `${l.slice(0, 10)}T${hhmm}`; };
const promo = (pct: number, skus: string[], start = day(2, "00:00"), end = day(6, "23:59")) => ({
  q: `Crie uma promoção de ${pct}% nos SKUs ${skus.join(", ")} de ${fmtLocal(start)} até ${fmtLocal(end)}`,
  plan: { ferramenta: "promocao", argumentos: { percentual: pct, skus, inicio: start, fim: end } },
});
const regular = async (offerId: string) => (await db.channelPrice.findFirstOrThrow({ where: { offerId, channel: { code: "site" } } })).regularPriceCents;

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin = (await loadSessionUser((await db.user.findUniqueOrThrow({ where: { email: env.SEED_ADMIN_EMAIL } })).id))!;
  flags.AI_CHAT_ENABLED = true; flags.AI_PROPOSALS_ENABLED = true; flags.AI_ACTIONS_ENABLED = true;
  pcb = (await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } })).id; rcv = (await db.product.findUniqueOrThrow({ where: { sku: "RCV-DH7508" } })).id;
  pcbOffer = (await db.productOffer.findFirstOrThrow({ where: { productId: pcb } })).id; rcvOffer = (await db.productOffer.findFirstOrThrow({ where: { productId: rcv } })).id;
  await setChannelPrice(admin, { channelCode: "site", offerId: pcbOffer, regularPriceCents: 35000 });
  await setChannelPrice(admin, { channelCode: "site", offerId: rcvOffer, regularPriceCents: 20000 });
  await setProductCost(admin, { productId: pcb, unitCostCents: 10000 });
  await setProductCost(admin, { productId: rcv, unitCostCents: 17000 });               // promoção de 10% ⇒ margem ~5,6% < mínimo de 10%
});
beforeEach(async () => { setAiProviderForTests(fake); resetBreakerForTests(); setExecutorHooksForTests(null); await db.aiUsageReservation.deleteMany(); await db.aiProposal.deleteMany(); });
afterAll(async () => { setAiProviderForTests(undefined); setExecutorHooksForTests(null); flags.AI_CHAT_ENABLED = false; flags.AI_PROPOSALS_ENABLED = false; flags.AI_ACTIONS_ENABLED = false; await truncateAll(); });

describe("AI-06 — promoção executada", () => {
  it("publica EXATAMENTE a prévia do domínio: agendada, com marca idempotente, auditoria da pessoa e preço promocional correto", async () => {
    const p = promo(10, ["PCB-P39"]);
    const v = await propose(p.q, p.plan);
    expect(v.execution.canExecute).toBe(true);
    const r = await confirm(v);
    expect(r.outcome, r.message).toBe("succeeded");
    const pr = await db.promotion.findFirstOrThrow({ where: { sourceProposalId: v.id }, include: { items: true } });
    expect(pr).toMatchObject({ type: "percent", value: 10, scope: "products", isActive: true });
    expect(pr.publishedAt).not.toBeNull(); expect(pr.items.map((i) => i.productId)).toEqual([pcb]);
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "promotion.published", entityId: pr.id } });
    expect(a).toMatchObject({ actorId: admin.id }); expect(a.after).toMatchObject({ via: "infinity_ai", proposalId: v.id, fingerprint: expect.stringMatching(/^[0-9a-f]{32}$/) });
    expect(r.message).toMatch(/agendada para/);
    expect((await confirm(v)).outcome).toBe("already");
    expect(await db.promotion.count({ where: { sourceProposalId: v.id } })).toBe(1);
  });

  it("teto de 30% do assistente: 35% vira bloqueio e nunca executa", async () => {
    const p = promo(35, ["PCB-P39"]);
    const v = await propose(p.q, p.plan);
    expect(v.blockers.map((b) => b.code)).toContain("ai_discount_cap");
    expect(v.execution.canExecute).toBe(false);
    expect(await confirm(v)).toMatchObject({ outcome: "refused", code: "blocked" });
  });

  it("ciência da central (margem abaixo do mínimo) é exigida no clique", async () => {
    const p = promo(10, ["RCV-DH7508"]);
    const v = await propose(p.q, p.plan);
    const need = v.execution.requiredAcks.map((a) => a.code);
    expect(need.some((c) => c.startsWith("ack:low_margin:"))).toBe(true);
    expect(await confirm(v, [])).toMatchObject({ outcome: "refused", code: "ack_missing" });
    expect((await confirm(v, need)).outcome).toBe("succeeded");
  });

  it("FILTRO: custo mudou depois da prévia ⇒ 'mudou', nada publicado", async () => {
    const p = promo(10, ["PCB-P39"]);
    const v = await propose(p.q, p.plan);
    await setProductCost(admin, { productId: pcb, unitCostCents: 12000 });
    expect(await confirm(v)).toMatchObject({ outcome: "changed", code: "changed_filter" });
    expect(await db.promotion.count({ where: { sourceProposalId: v.id } })).toBe(0);
  });

  it("TRANSAÇÃO: preço mudou depois do claim ⇒ 'mudou' com os produtos travados, nada publicado", async () => {
    const p = promo(10, ["PCB-P39"]);
    const v = await propose(p.q, p.plan);
    setExecutorHooksForTests({ afterClaim: async () => { await setChannelPrice(admin, { channelCode: "site", offerId: pcbOffer, regularPriceCents: 36000 }); } });
    expect(await confirm(v)).toMatchObject({ outcome: "changed", code: "changed_transaction" });
    expect(await db.promotion.count({ where: { sourceProposalId: v.id } })).toBe(0);
  });

  it("escritor de preço concorrente ESPERA a trava do produto e aplica depois da publicação", async () => {
    const p = promo(10, ["PCB-P39"]);
    const v = await propose(p.q, p.plan);
    let panel: Promise<unknown> | null = null;
    setExecutorHooksForTests({ beforeEffect: async () => { panel = setChannelPrice(admin, { channelCode: "site", offerId: pcbOffer, regularPriceCents: 37000 }); await new Promise((ok) => setTimeout(ok, 300)); } });
    const r = await confirm(v);
    expect(r.outcome, r.message).toBe("succeeded");
    await panel;
    expect(await regular(pcbOffer)).toBe(37000);
    const pr = await db.promotion.findFirstOrThrow({ where: { sourceProposalId: v.id } });
    const [pub, price] = await Promise.all([db.auditLog.findFirstOrThrow({ where: { action: "promotion.published", entityId: pr.id } }), db.auditLog.findFirstOrThrow({ where: { action: "price.updated", after: { path: ["regularPriceCents"], equals: 37000 } } })]);
    expect(pub.createdAt.getTime()).toBeLessThanOrEqual(price.createdAt.getTime());
  });

  it("editar promoção PUBLICADA trava também o produto que SAI dela: a edição espera quem segura a trava desse produto", async () => {
    // janela distante (sem conflito com as promoções dos outros testes); publicada = `publishedAt` preenchido
    const base = { name: "Integração — produto que sai", type: "percent", value: 5, startsAt: new Date(Date.now() + 30 * 86_400_000), endsAt: new Date(Date.now() + 33 * 86_400_000), scope: "products" };
    const d1 = { ...base, productIds: [pcb, rcv] };
    const pv1 = await previewPromotion(admin, d1);
    const created = await savePromotion(admin, { mode: "publish", draft: d1, fingerprint: pv1.fingerprint, ack: pv1.acks.map((a) => a.code) });
    const d2 = { ...base, productIds: [pcb] };                                     // RCV sai da promoção publicada
    const pv2 = await previewPromotion(admin, d2, { excludeId: created.id });
    let locked!: () => void; const holding = new Promise<void>((ok) => { locked = ok; }); let released = 0;
    const hold = db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM products WHERE id = ${rcv}::uuid FOR UPDATE`; locked();
      await new Promise((ok) => setTimeout(ok, 1500)); released = Date.now();
    }, { timeout: 15_000 });
    await holding;
    const edit = savePromotion(admin, { id: created.id, version: created.version, mode: "publish", draft: d2, fingerprint: pv2.fingerprint, ack: pv2.acks.map((a) => a.code) }).then(() => Date.now());
    await hold;
    expect(await edit).toBeGreaterThanOrEqual(released);
    expect((await db.promotion.findUniqueOrThrow({ where: { id: created.id }, include: { items: true } })).items.map((x) => x.productId)).toEqual([pcb]);
  }, 30_000);
});

describe("AI-06 — preço no site executado", () => {
  it("troca só o preço REGULAR, com histórico, auditoria e marca da proposta", async () => {
    await setChannelPrice(admin, { channelCode: "site", offerId: pcbOffer, regularPriceCents: 35000, wholesalePriceCents: 30000, wholesaleMinQty: 10 });
    const v = await propose("Mude o preço do SKU PCB-P39 para R$ 360,00", { ferramenta: "preco_canal", argumentos: { sku: "PCB-P39", preco: "R$ 360,00" } });
    expect(v.preview.table?.rows[0]).toEqual(["Preço regular", expect.stringMatching(/350,00/), expect.stringMatching(/360,00/)]);
    const r = await confirm(v);
    expect(r.outcome, r.message).toBe("succeeded");
    const cp = await db.channelPrice.findFirstOrThrow({ where: { offerId: pcbOffer, channel: { code: "site" } } });
    expect(cp).toMatchObject({ regularPriceCents: 36000, wholesalePriceCents: 30000, wholesaleMinQty: 10, isActive: true });
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "price.updated", entityId: cp.id }, orderBy: { createdAt: "desc" } });
    expect(a).toMatchObject({ actorId: admin.id }); expect(a.after).toMatchObject({ via: "infinity_ai", proposalId: v.id, regularPriceCents: 36000 });
    expect(await db.priceHistory.count({ where: { offerId: pcbOffer, newCents: 36000 } })).toBeGreaterThan(0);
  });

  it("abaixo do custo e corte acima de 30% bloqueiam; preço igual não vira proposta", async () => {
    const loss = await propose("Mude o preço do SKU PCB-P39 para R$ 90,00", { ferramenta: "preco_canal", argumentos: { sku: "PCB-P39", preco: "R$ 90,00" } });
    expect(loss.blockers.map((b) => b.code)).toEqual(expect.arrayContaining(["loss", "ai_price_cut_cap"]));
    expect(await confirm(loss)).toMatchObject({ outcome: "refused", code: "blocked" });
    expect((await ask("Mude o preço do SKU PCB-P39 para R$ 360,00", { ferramenta: "preco_canal", argumentos: { sku: "PCB-P39", preco: "R$ 360,00" } })).status).toBe("refused");
  });

  it("o valor tem de estar escrito: preço diferente do pedido ⇒ pergunta; opção de venda ambígua ⇒ pergunta", async () => {
    expect((await ask("Mude o preço do SKU PCB-P39 para R$ 380,00", { ferramenta: "preco_canal", argumentos: { sku: "PCB-P39", preco: "R$ 999,00" } })).status).toBe("clarify");
    const amb = await ask("Mude o preço do SKU PIX-P39-OUT para R$ 60,00", { ferramenta: "preco_canal", argumentos: { sku: "PIX-P39-OUT", preco: "R$ 60,00" } });
    expect(amb.status).toBe("clarify");
    expect((amb as { message: string }).message).toMatch(/Para qual opção de venda/);
    expect(await db.aiProposal.count()).toBe(0);
  });

  it("custo alterado depois do claim ⇒ 'mudou' (a margem mostrada não vale mais); preço intacto", async () => {
    const v = await propose("Mude o preço do SKU PCB-P39 para R$ 370,00", { ferramenta: "preco_canal", argumentos: { sku: "PCB-P39", preco: "R$ 370,00" } });
    setExecutorHooksForTests({ afterClaim: async () => { await setProductCost(admin, { productId: pcb, unitCostCents: 13000 }); } });
    expect(await confirm(v)).toMatchObject({ outcome: "changed", code: "changed_transaction" });
    expect(await regular(pcbOffer)).toBe(36000);
  });
});

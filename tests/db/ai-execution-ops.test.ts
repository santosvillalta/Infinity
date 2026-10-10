/**
 * Infinity AI — AI-07: ESTOQUE, PEDIDOS e MANUTENÇÃO com confirmação (banco `_test`, provedor falso). Prova:
 *  - entrada de estoque = MOVIMENTO (nunca saldo direto) com referência idempotente única; saldo alterado depois da prévia ⇒ "mudou";
 *  - status operacional do pedido pelo service de domínio (máquina de estados, exceções, expedição); e-mail de "enviado"
 *    só com ciência explícita e só DEPOIS do commit (nunca quando nada foi gravado);
 *  - cancelar pedido: só PRÉVIA, nunca executável (decisão do dono), nem por chamada direta;
 *  - etapa interna do orçamento (em análise / recusado) com o orçamento travado; transição inválida bloqueia.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { env } from "@config/env";
import type { SessionUser } from "@/modules/auth/rbac";
import { loadSessionUser } from "@/modules/auth/session-user";
import { adjustStock, getStock, recordMovement } from "@/modules/inventory/inventory.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";
import { setAiProviderForTests } from "@/modules/ai/provider";
import { resetBreakerForTests } from "@/modules/ai/circuit-breaker";
import type { AiInsightProvider, AiInterpretRequest } from "@/modules/ai/ports/ai-insight-provider";
import { askAi, type ChatResult } from "@/modules/ai/agent/chat.service";
import { getProposalView, type ProposalView } from "@/modules/ai/agent/proposals.service";
import { confirmProposal, setExecutorHooksForTests } from "@/modules/ai/actions/executor";
import { changeQuoteStatus, changeQuoteStatusTx } from "@/modules/quotes/quotes.service";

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
let admin: SessionUser; let rcv = ""; let siteId = ""; let customerId = "";
const flags = env as { AI_CHAT_ENABLED: boolean; AI_PROPOSALS_ENABLED: boolean; AI_ACTIONS_ENABLED: boolean };
type Visible = Extract<ProposalView, { visible: true }>;

async function ask(question: string, plan: Plan | null) { fake.next = plan; return askAi(admin, { question, requestKey: randomUUID() }); }
async function propose(question: string, plan: Plan) {
  const r = await ask(question, plan);
  expect(r.status, JSON.stringify(r)).toBe("proposal");
  return (await getProposalView(admin, (r as Extract<ChatResult, { status: "proposal" }>).proposalId)) as Visible;
}
const confirm = (v: Visible, acks: string[] = v.execution.requiredAcks.map((a) => a.code)) => confirmProposal(admin, { proposalId: v.id, fingerprint: v.fingerprint, acks });
async function order(status: "awaiting_payment" | "paid" | "preparing" | "shipped", opts: { shipment?: boolean } = {}) {
  const offer = await db.productOffer.findFirstOrThrow({ where: { productId: rcv } });
  const o = await db.order.create({ data: { channelId: siteId, customerId, status, paidAt: status === "awaiting_payment" ? null : new Date(Date.now() - 3_600_000), subtotalCents: 20000, totalCents: 20000,
    customerSnapshot: { name: "Cliente Operacional", email: "cliente.op@exemplo.com" }, shippingAddress: { street: "Rua X" },
    items: { create: [{ productId: rcv, offerId: offer.id, quantity: 1, baseUnits: 1, unitPriceCents: 20000, totalCents: 20000, skuSnapshot: "RCV-DH7508", nameSnapshot: "Receiving" }] } } });
  if (opts.shipment) await db.shipment.create({ data: { orderId: o.id, provider: "manual", serviceName: "Transportadora teste", trackingCode: "BR123", status: "pending" } });
  return { id: o.id, number: Number(o.number) };
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin = (await loadSessionUser((await db.user.findUniqueOrThrow({ where: { email: env.SEED_ADMIN_EMAIL } })).id))!;
  flags.AI_CHAT_ENABLED = true; flags.AI_PROPOSALS_ENABLED = true; flags.AI_ACTIONS_ENABLED = true;
  setEmailSenderForTests(new ConsoleEmailSender());
  rcv = (await db.product.findUniqueOrThrow({ where: { sku: "RCV-DH7508" } })).id;
  siteId = (await db.salesChannel.findUniqueOrThrow({ where: { code: "site" } })).id;
  customerId = (await db.customer.create({ data: { name: "Cliente Operacional", email: `op-${randomUUID()}@teste.local` } })).id;
});
beforeEach(async () => { setAiProviderForTests(fake); resetBreakerForTests(); setExecutorHooksForTests(null); await db.aiUsageReservation.deleteMany(); await db.aiProposal.deleteMany(); });
afterAll(async () => { setAiProviderForTests(undefined); setExecutorHooksForTests(null); setEmailSenderForTests(null); flags.AI_CHAT_ENABLED = false; flags.AI_PROPOSALS_ENABLED = false; flags.AI_ACTIONS_ENABLED = false; await truncateAll(); });

const ENTRY = { q: "Adicione 10 unidades do SKU RCV-DH7508 ao estoque, motivo: compra do fornecedor", plan: { ferramenta: "entrada_estoque", argumentos: { sku: "RCV-DH7508", quantidade: 10, motivo: "compra do fornecedor" } } };

describe("AI-07 — entrada de estoque executada", () => {
  it("registra UM movimento de entrada com referência da proposta (nunca saldo direto); o índice único impede o segundo", async () => {
    const before = await getStock(rcv);
    const v = await propose(ENTRY.q, ENTRY.plan);
    const r = await confirm(v);
    expect(r.outcome, r.message).toBe("succeeded");
    expect((await getStock(rcv)).onHand).toBe(before.onHand + 10);
    const m = await db.inventoryMovement.findFirstOrThrow({ where: { referenceType: "ai_proposal", referenceId: v.id } });
    expect(m).toMatchObject({ type: "in_", quantity: 10, createdById: admin.id });
    expect(m.note).toMatch(/^Infinity AI: compra do fornecedor/);
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "inventory.movement.recorded", entityId: rcv }, orderBy: { createdAt: "desc" } })).after).toMatchObject({ via: "infinity_ai", proposalId: v.id });
    expect((await confirm(v)).outcome).toBe("already");
    await expect(db.inventoryMovement.create({ data: { productId: rcv, type: "in_", quantity: 10, referenceType: "ai_proposal", referenceId: v.id } })).rejects.toThrow();
    expect(await db.inventoryMovement.count({ where: { referenceType: "ai_proposal", referenceId: v.id } })).toBe(1);
  });

  it("a marca `ai_proposal` é reservada: formulário do painel montado à mão é recusado (não forja autoria nem bloqueia a proposta)", async () => {
    const v = await propose(ENTRY.q, ENTRY.plan);
    const before = (await getStock(rcv)).onHand;
    await expect(recordMovement(admin, { productId: rcv, type: "in_", quantity: "3", note: "forjado", referenceType: "ai_proposal", referenceId: v.id })).rejects.toThrow(/Referência reservada ao Infinity AI/);
    expect((await getStock(rcv)).onHand).toBe(before);
    expect(await db.inventoryMovement.count({ where: { referenceType: "ai_proposal", referenceId: v.id } })).toBe(0);
    expect((await confirm(v)).outcome).toBe("succeeded");                            // a execução legítima continua possível
    expect(await db.inventoryMovement.count({ where: { referenceType: "ai_proposal", referenceId: v.id } })).toBe(1);
  });

  it("saldo mudou depois do claim (venda/ajuste) ⇒ 'mudou' com os números novos; nada gravado pela IA", async () => {
    const v = await propose(ENTRY.q, ENTRY.plan);
    setExecutorHooksForTests({ afterClaim: async () => { await adjustStock(admin, { productId: rcv, kind: "entrada", quantity: 1, reason: "ajuste no painel" }); } });
    const r = await confirm(v);
    expect(r).toMatchObject({ outcome: "changed", code: "changed_transaction" });
    expect(r.message).toMatch(/O estoque mudou depois da prévia \(agora: \d+ em estoque/);
    expect(await db.inventoryMovement.count({ where: { referenceType: "ai_proposal", referenceId: v.id } })).toBe(0);
  });
});

describe("AI-07 — situação operacional do pedido", () => {
  it("pago → em preparação pelo service de domínio, com auditoria da pessoa e sem e-mail", async () => {
    const o = await order("paid");
    const v = await propose(`Marque o pedido ${o.number} como em preparação`, { ferramenta: "status_pedido", argumentos: { numero: o.number, situacao: "em_preparacao" } });
    expect(v.execution.requiredAcks).toEqual([]);
    const r = await confirm(v);
    expect(r.outcome, r.message).toBe("succeeded");
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("preparing");
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "order.status.preparing", entityId: o.id } })).after).toMatchObject({ via: "infinity_ai", proposalId: v.id });
    expect(await db.auditLog.count({ where: { entityId: o.id, action: { startsWith: "email.sent" } } })).toBe(0);
  });

  it("enviado sem expedição registrada bloqueia; com expedição exige ciência do e-mail e o e-mail sai só depois do commit", async () => {
    const semExp = await order("preparing");
    const b = await propose(`Marque o pedido ${semExp.number} como enviado`, { ferramenta: "status_pedido", argumentos: { numero: semExp.number, situacao: "enviado" } });
    expect(b.blockers.map((x) => x.code)).toContain("no_shipment");
    expect(b.execution.canExecute).toBe(false);
    const o = await order("preparing", { shipment: true });
    const v = await propose(`Marque o pedido ${o.number} como enviado`, { ferramenta: "status_pedido", argumentos: { numero: o.number, situacao: "enviado" } });
    expect(v.execution.requiredAcks.map((a) => a.code)).toEqual(["ack:customer_email"]);
    expect(await confirm(v, [])).toMatchObject({ outcome: "refused", code: "ack_missing" });
    // a transação falha ANTES do commit ⇒ nada gravado e NENHUM e-mail
    setExecutorHooksForTests({ beforeCommit: async () => { throw new Error("queda antes do commit"); } });
    expect((await confirm(v)).outcome).toBe("failed");
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("preparing");
    expect(await db.auditLog.count({ where: { entityId: o.id, action: "email.sent.order_shipped" } })).toBe(0);
    // nova proposta, agora sem queda: enviado + e-mail depois do commit
    setExecutorHooksForTests(null);
    const v2 = await propose(`Marque o pedido ${o.number} como enviado`, { ferramenta: "status_pedido", argumentos: { numero: o.number, situacao: "enviado" } });
    const r = await confirm(v2);
    expect(r.outcome, r.message).toBe("succeeded");
    const after = await db.order.findUniqueOrThrow({ where: { id: o.id } });
    expect(after.status).toBe("shipped"); expect(after.shippedAt).not.toBeNull();
    expect(await db.auditLog.count({ where: { entityId: o.id, action: "email.sent.order_shipped" } })).toBe(1);
  });

  it("situação alterada depois do claim ⇒ 'mudou' com o pedido travado; nada gravado pela IA", async () => {
    const o = await order("paid");
    const v = await propose(`Marque o pedido ${o.number} como em preparação`, { ferramenta: "status_pedido", argumentos: { numero: o.number, situacao: "em_preparacao" } });
    setExecutorHooksForTests({ afterClaim: async () => { await db.order.update({ where: { id: o.id }, data: { status: "preparing" } }); } });
    expect(await confirm(v)).toMatchObject({ outcome: "changed", code: "changed_transaction" });
    expect(await db.auditLog.count({ where: { action: "order.status.preparing", entityId: o.id } })).toBe(0);
  });

  it("o número tem de estar na pergunta e a situação também", async () => {
    const o = await order("paid");
    expect((await ask(`Marque o pedido ${o.number + 1000} como em preparação`, { ferramenta: "status_pedido", argumentos: { numero: o.number, situacao: "em_preparacao" } })).status).toBe("clarify");
    expect((await ask(`Mexa no pedido ${o.number}`, { ferramenta: "status_pedido", argumentos: { numero: o.number, situacao: "enviado" } })).status).toBe("clarify");
    expect(await db.aiProposal.count()).toBe(0);
  });
});

describe("AI-07 — cancelar pedido é SÓ prévia (decisão do dono)", () => {
  it("aguardando pagamento: prévia completa, link para a tela, nunca executável — nem por chamada direta", async () => {
    const o = await order("awaiting_payment");
    const v = await propose(`Cancele o pedido ${o.number}`, { ferramenta: "cancelar_pedido", argumentos: { numero: o.number } });
    expect(v.blockers).toEqual([]);
    expect(v.execution).toMatchObject({ executable: false, canExecute: false, irreversible: true, unavailable: expect.stringMatching(/decisão do dono/) });
    expect(v.preview.link).toEqual({ label: `Abrir o pedido #${o.number} para cancelar`, href: `/admin/pedidos/${o.id}` });
    expect(await confirm(v)).toMatchObject({ outcome: "refused", code: "not_executable" });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("awaiting_payment");
  });

  it("pedido pago: prévia mostra que exige estorno (bloqueio)", async () => {
    const o = await order("paid");
    const v = await propose(`Cancele o pedido ${o.number}`, { ferramenta: "cancelar_pedido", argumentos: { numero: o.number } });
    expect(v.blockers.map((b) => b.code)).toContain("paid");
  });

  it("Checkout Pro (integração com a main): link aberto ⇒ prévia diz fim da vigência + consulta; criação não confirmada ⇒ bloqueio como na tela do pedido", async () => {
    // toda sessão nasce `creating` (trigger da main); depois avança como o serviço faria
    const session = async (orderId: string, state: "creating" | "open") => { const id = randomUUID();
      await db.checkoutSession.create({ data: { id, orderId, gateway: "fixture", state: "creating", amountCents: 20000, methods: ["credit_card", "pix"], idempotencyKey: `cps-${id}`,
        externalReference: `INFS-AI-${id}`, expectedEnvironment: "homologation", expectedAccountId: "100200300", termEndsAt: new Date(Date.now() + 1_800_000) } });
      if (state === "open") await db.checkoutSession.update({ where: { id }, data: { state, preferenceId: `pref-${id}`, checkoutUrl: "https://checkout.example.test/p", envCheck: "match" } }); };
    const open = await order("awaiting_payment"); await session(open.id, "open");
    const v = await propose(`Cancele o pedido ${open.number}`, { ferramenta: "cancelar_pedido", argumentos: { numero: open.number } });
    expect(v.blockers).toEqual([]);
    expect(v.warnings.find((w) => w.code === "best_effort")?.message).toMatch(/link de pagamento do Mercado Pago.*consulta de volta/);
    expect(JSON.stringify(v.preview.table)).toMatch(/Mercado Pago \(Checkout Pro\) — fim da vigência do link pedido e consulta de volta/);
    const unknown = await order("awaiting_payment"); await session(unknown.id, "creating");   // criação ainda não confirmada
    const u = await propose(`Cancele o pedido ${unknown.number}`, { ferramenta: "cancelar_pedido", argumentos: { numero: unknown.number } });
    expect(u.blockers.map((b) => b.code)).toContain("unknown_checkout");
  });

  it("espelha o cancelamento real: cobrança ANTIGA não confirmada bloqueia mesmo atrás de uma nova; só a cobrança direta pendente é 'encerrada', com rótulo legível", async () => {
    // tentativa ANTIGA com criação desconhecida + tentativa mais NOVA já encerrada (recusada): a última não decide
    const o = await order("awaiting_payment");
    await db.payment.create({ data: { orderId: o.id, gateway: "fixture", method: "pix", status: "pending", creationStatus: "unknown", amountCents: 20000, createdAt: new Date(Date.now() - 600_000) } });
    await db.payment.create({ data: { orderId: o.id, gateway: "fixture", method: "credit_card", status: "rejected", creationStatus: "created", amountCents: 20000, externalId: `ai-${randomUUID()}` } });
    const v = await propose(`Cancele o pedido ${o.number}`, { ferramenta: "cancelar_pedido", argumentos: { numero: o.number } });
    expect(v.blockers.map((b) => b.code)).toContain("unknown_charge");
    // cobrança direta pendente: "encerrada no provedor", com o rótulo legível da forma de pagamento
    const p = await order("awaiting_payment");
    await db.payment.create({ data: { orderId: p.id, gateway: "fixture", method: "credit_card", status: "pending", creationStatus: "created", amountCents: 20000, externalId: `ai-${randomUUID()}` } });
    const pv = await propose(`Cancele o pedido ${p.number}`, { ferramenta: "cancelar_pedido", argumentos: { numero: p.number } });
    expect(JSON.stringify(pv.preview.table)).toMatch(/Cartão de crédito pendente — encerrada no provedor/);
    expect(pv.warnings.map((w) => w.code)).toContain("best_effort");
    const none = await order("awaiting_payment");
    const n = await propose(`Cancele o pedido ${none.number}`, { ferramenta: "cancelar_pedido", argumentos: { numero: none.number } });
    expect(JSON.stringify(n.preview.table)).toMatch(/nenhuma cobrança pendente a encerrar/);
    expect(n.warnings.map((w) => w.code)).not.toContain("best_effort");
  });
});

describe("AI-07 — etapa do orçamento", () => {
  it("novo → em análise e depois recusado; auditoria com a proposta; transição inválida bloqueia", async () => {
    const q = await db.quote.create({ data: { name: "Cliente Orçamento", email: "orc@exemplo.com", phone: "11999990000", kind: "maintenance", status: "new_" } });
    const n = Number(q.number);
    const v = await propose(`Coloque o orçamento ${n} em análise`, { ferramenta: "etapa_orcamento", argumentos: { numero: n, etapa: "em_analise" } });
    expect((await confirm(v)).outcome).toBe("succeeded");
    expect((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status).toBe("in_progress");
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "quote.status.in_progress", entityId: q.id } })).after).toMatchObject({ via: "infinity_ai", proposalId: v.id });
    const v2 = await propose(`Marque o orçamento ${n} como recusado`, { ferramenta: "etapa_orcamento", argumentos: { numero: n, etapa: "recusado" } });
    expect((await confirm(v2)).outcome).toBe("succeeded");
    expect((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status).toBe("rejected");
    await db.quote.update({ where: { id: q.id }, data: { status: "converted" } });
    const v3 = await propose(`Coloque o orçamento ${n} em análise`, { ferramenta: "etapa_orcamento", argumentos: { numero: n, etapa: "em_analise" } });
    expect(v3.blockers.map((b) => b.code)).toContain("transition");
  });

  it("orçamento alterado depois do claim ⇒ 'mudou'", async () => {
    const q = await db.quote.create({ data: { name: "Cliente Orçamento 2", email: "orc2@exemplo.com", phone: "11999990001", kind: "products", status: "new_" } });
    const n = Number(q.number);
    const v = await propose(`Coloque o orçamento ${n} em análise`, { ferramenta: "etapa_orcamento", argumentos: { numero: n, etapa: "em_analise" } });
    setExecutorHooksForTests({ afterClaim: async () => { await db.quote.update({ where: { id: q.id }, data: { adminNotes: "editado no painel" } }); } });
    expect(await confirm(v)).toMatchObject({ outcome: "changed", code: "changed_transaction" });
    expect((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status).toBe("new_");
  });
});

describe("Integração com a main — mudança de etapa junta a trava (AI-07) e o estado visto (SEC-01/F4)", () => {
  it("cliente aceita enquanto o painel recusa: o painel ESPERA a trava, vê 'aceito' ≠ 'enviado' (visto) e recebe conflito — o aceite nunca é sobrescrito", async () => {
    const q = await db.quote.create({ data: { name: "Cliente Corrida", email: "corrida@exemplo.com", phone: "11999990002", kind: "products", status: "sent" } });
    let locked!: () => void; const holding = new Promise<void>((ok) => { locked = ok; });
    // "aceite do cliente" em curso: trava o orçamento, demora e grava `accepted`
    const accept = db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM quotes WHERE id = ${q.id}::uuid FOR UPDATE`; locked();
      await new Promise((ok) => setTimeout(ok, 1500));
      await tx.quote.update({ where: { id: q.id }, data: { status: "accepted" } });
    }, { timeout: 10_000 });
    await holding;
    // o painel leu "enviado" (expectedFrom) e decide recusar — sent → rejected e accepted → rejected são transições válidas
    const reject = changeQuoteStatus(admin, q.id, "rejected", undefined, { expectedFrom: "sent" });
    await accept;
    await expect(reject).rejects.toThrow(/O orçamento mudou enquanto a decisão era gravada/);
    expect((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status).toBe("accepted");
    expect(await db.auditLog.count({ where: { action: "quote.status.rejected", entityId: q.id } })).toBe(0);
  }, 30_000);

  it("tela antiga (estado visto diferente) é recusada antes; a transação também recusa estado visto divergente (caminho da IA)", async () => {
    const q = await db.quote.create({ data: { name: "Cliente Visto", email: "visto@exemplo.com", phone: "11999990003", kind: "products", status: "in_progress" } });
    await expect(changeQuoteStatus(admin, q.id, "rejected", undefined, { expectedFrom: "new_" })).rejects.toThrow(/mudou desde que você abriu a página/);
    await expect(db.$transaction((tx) => changeQuoteStatusTx(tx, admin, q.id, "rejected", "teste", { expectedFrom: "new_" }))).rejects.toThrow(/mudou enquanto a decisão era gravada/);
    expect((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status).toBe("in_progress");
    // estado visto certo: grava e audita uma vez
    expect(await db.$transaction((tx) => changeQuoteStatusTx(tx, admin, q.id, "rejected", "teste", { expectedFrom: "in_progress" }))).toEqual({ changed: true });
    expect(await db.auditLog.count({ where: { action: "quote.status.rejected", entityId: q.id } })).toBe(1);
  });
});

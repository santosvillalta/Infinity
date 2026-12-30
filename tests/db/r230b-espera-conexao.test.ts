/**
 * R-230b — espera máxima por conexão com o banco. Com o conjunto de conexões cheio, quem pede uma desiste em vez de esperar
 * sem fim; e desistir NUNCA decide dinheiro: cobrança, sessão e estorno ficam sem resultado (nunca "falhou" nem "estornado"),
 * o aviso do provedor responde erro e o reenvio tem um efeito só. Banco `_test`, provedor SIMULADO.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { RecordingSender } from "./helpers/stage26";
import { db, truncateAll } from "./setup";
import { admin, customer, orderFor, setupStore } from "./helpers/stage25";
import { FakeCheckoutPro } from "./helpers/fake-checkout-pro";
import { FakeMP } from "./helpers/fake-mp";
import { RefundMP } from "./helpers/fake-mp-refunds";
import * as Pay from "@/modules/payments/payments.service";
import * as CS from "@/modules/payments/checkout-sessions.service";
import * as Refunds from "@/modules/payments/refunds.service";
import { reconcilePaymentCreation } from "@/modules/payments/payment-creation.service";
import { mercadoLivreTokenStore } from "@/modules/marketplace/ml-connection.service";
import { runWithLock } from "@/jobs/runner";
import { GET as health } from "@/app/api/health/route";

const EMAIL = "r230b@exemplo.com";
const ON = { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation" as const, MP_EXPECTED_ACCOUNT_ID: "123456" };
const SIM_OBSERVED = { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } };
const POOL = 10;   // padrão do `pg`: src/lib/db.ts não define `max`
const later = (min: number) => new Date(Date.now() + min * 60_000);
let cliente = "";

/** Ocupa `n` conexões do conjunto com transações paradas; devolve quem solta. */
async function encher(n = POOL) {
  let soltar!: () => void; const solto = new Promise<void>((r) => { soltar = r; });
  let dentro = 0; let cheio!: () => void; const pronto = new Promise<void>((r) => { cheio = r; });
  const donos = Array.from({ length: n }, () => db.$transaction(async (tx) => { await tx.$queryRaw`SELECT 1`; if (++dentro === n) cheio(); await solto; }, { timeout: 90_000, maxWait: 30_000 }));
  await pronto;
  return async () => { soltar(); await Promise.all(donos); };
}
/** Como terminou: resposta, erro, ou "sem resposta" no prazo (o defeito: esperar sem fim). */
async function corre<T>(p: Promise<T>, ms = 15_000) {
  const t0 = performance.now(); let timer!: NodeJS.Timeout;
  const r = await Promise.race([
    p.then((v) => ({ fim: "respondeu" as const, v, erro: "" }), (e: Error) => ({ fim: "erro" as const, v: undefined, erro: e.message })),
    new Promise<{ fim: "sem resposta"; v: undefined; erro: string }>((res) => { timer = setTimeout(() => res({ fim: "sem resposta", v: undefined, erro: "" }), ms); }),
  ]);
  clearTimeout(timer);
  return { ...r, ms: performance.now() - t0 };
}
/** Enche o conjunto DEPOIS que o provedor responde (ou falha) e roda `acao`; solta no fim, aconteça o que acontecer. */
function depoisDaResposta() {
  let solta: (() => Promise<void>) | null = null;
  return {
    async encherAgora() { solta = await encher(); },
    /** `soltarEm`: libera o conjunto depois desse tempo, ainda com a ação em andamento. */
    async correr<T>(acao: () => Promise<T>, soltarEm?: number) {
      const p = acao();
      let timer: NodeJS.Timeout | undefined; let solto = false;
      const libera = async () => { if (!solto) { solto = true; await solta?.(); } };
      if (soltarEm) timer = setTimeout(() => void libera(), soltarEm);
      try { return await corre(p, soltarEm ? 30_000 : 60_000); }
      finally { clearTimeout(timer); await libera(); await p.catch(() => undefined); }
    },
  };
}

beforeAll(async () => { await truncateAll(); await setupStore(); cliente = await customer(EMAIL); setEmailSenderForTests(new RecordingSender()); }, 120_000);   // R-241 B-2: o aviso de pagamento aprovado vai pela fila (que não finge envio com o console)
beforeEach(() => { CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); Pay.setGatewayForTests(null); Pay.setCheckoutProObservableForTests(false); });
afterAll(async () => {
  CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); Pay.setGatewayForTests(null); Pay.setCheckoutProObservableForTests(false);
  setEmailSenderForTests(null); await truncateAll(); await db.$disconnect();
});

describe("R-230b — a espera termina", () => {
  it("consulta com o conjunto cheio desiste em cerca de 8 s e depois volta a funcionar", async () => {
    const solta = await encher();
    const r = await corre(db.order.count());
    await solta();
    expect(r.fim).toBe("erro");
    expect(r.erro).toMatch(/timeout|connect/i);
    expect(r.ms).toBeGreaterThan(7_000); expect(r.ms).toBeLessThan(11_000);
    await expect(db.order.count()).resolves.toBeGreaterThanOrEqual(0);
  });

  it("transações abandonadas na fila não levam conexão embora", async () => {
    const solta = await encher();
    const desistidas = await Promise.all(Array.from({ length: 20 }, () => corre(db.$transaction((tx) => tx.order.count()))));
    await solta();
    expect(desistidas.map((x) => x.fim)).toEqual(Array(20).fill("erro"));
    const depois = await corre(Promise.all(Array.from({ length: 30 }, () => db.order.count())), 5_000);
    expect(depois.fim).toBe("respondeu");
    const de_novo = await corre(encher(), 5_000);
    expect(de_novo.fim).toBe("respondeu");   // as 10 continuam disponíveis
    await de_novo.v!();
  });

  it("/api/health responde 503 em até 3 s, sem detalhe interno", async () => {
    const solta = await encher();
    const puro = await corre(health(new Request("http://loja/api/health")));
    const comWorker = await corre(health(new Request("http://loja/api/health?worker=1")));
    await solta();
    for (const r of [puro, comWorker]) {
      expect(r.fim).toBe("respondeu");
      expect(r.ms).toBeLessThan(3_000);
      expect(r.v!.status).toBe(503);
      const corpo = await r.v!.json();
      expect(Object.keys(corpo).sort()).toEqual(["db", "ok", "service", "time"]);
      expect(corpo).toMatchObject({ ok: false, db: "unavailable" });
    }
    expect((await health(new Request("http://loja/api/health"))).status).toBe(200);
  }, 60_000);
});

describe("R-230b — entre a resposta do provedor e a gravação", () => {
  async function sessaoCom(modo: "ok" | "exec_timeout") {
    const fake = new FakeCheckoutPro(); fake.modes = [modo];
    CS.setCheckoutProForTests({ gateway: fake, env: ON, observed: SIM_OBSERVED, contracts: null });
    const o = await orderFor(cliente, EMAIL, "awaiting_payment");
    const passo = depoisDaResposta();
    const cria = fake.createPreference.bind(fake);
    fake.createPreference = async (input) => { try { return await cria(input); } finally { await passo.encherAgora(); } };
    const r = await passo.correr(() => CS.openCheckoutSession(o.orderId));
    fake.createPreference = cria;
    return { fake, o, r };
  }

  it.each(["ok", "exec_timeout"] as const)("sessão do Checkout Pro (provedor: %s): nunca 'failed'; a conciliação acha e abre", async (modo) => {
    const { fake, o, r } = await sessaoCom(modo);
    expect(r.fim).toBe("erro");
    const s = await db.checkoutSession.findFirstOrThrow({ where: { orderId: o.orderId } });
    expect(s.state).toBe("creating");
    await CS.reconcileCheckoutSession(s.id, { trigger: "job", now: later(60) });
    expect((await db.checkoutSession.findUniqueOrThrow({ where: { id: s.id } })).state).toBe("open");
    const denovo = await CS.openCheckoutSession(o.orderId);
    expect(denovo.sessionId).toBe(s.id);
    expect(fake.calls).toBe(1);   // uma preferência só
  }, 90_000);

  it("cobrança direta: a tentativa continua viva, nunca 'failed', e a conciliação liga a cobrança", async () => {
    const mp = new FakeMP(); Pay.setGatewayForTests(mp);
    const o = await orderFor(cliente, EMAIL, "awaiting_payment");
    const passo = depoisDaResposta();
    const cria = mp.createPayment.bind(mp);
    mp.createPayment = async (input) => { const v = await cria(input); await passo.encherAgora(); return v; };
    const r = await passo.correr(() => Pay.payOrder({ orderId: o.orderId, method: "pix" }));
    mp.createPayment = cria;
    expect(r.fim).toBe("erro");
    const p = await db.payment.findFirstOrThrow({ where: { orderId: o.orderId } });
    expect(p).toMatchObject({ creationStatus: "requesting", status: "pending", externalId: null });
    await reconcilePaymentCreation(p.id, { trigger: "job", now: later(60) });
    expect(await db.payment.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ creationStatus: "created", externalId: mp.charges[0]!.externalId });
    await Pay.payOrder({ orderId: o.orderId, method: "pix" });
    expect(mp.calls).toBe(1);
    expect(await db.payment.count({ where: { orderId: o.orderId } })).toBe(1);
  }, 90_000);

  async function estornoCom(soltarEm?: number, modo: "ok" | "http_401" = "ok") {
    const mp = new RefundMP(); mp.refundModes = [modo]; Pay.setGatewayForTests(mp);
    const o = await orderFor(cliente, EMAIL, "paid");
    const ext = `7${Date.now()}`;
    await db.payment.updateMany({ where: { orderId: o.orderId }, data: { externalId: ext, amountCents: 10_000 } });
    mp.paidOf.set(ext, 10_000);
    const pay = await db.payment.findFirstOrThrow({ where: { orderId: o.orderId } });
    const passo = depoisDaResposta();
    const estorna = mp.refund.bind(mp);
    mp.refund = async (...a) => { try { return await estorna(...a); } finally { await passo.encherAgora(); } };
    const r = await passo.correr(() => Refunds.requestRefund(admin, { orderId: o.orderId, paymentId: pay.id, reason: "adjustment", amountCents: 10_000, idempotencyKey: `r230b-${ext}` }), soltarEm);
    mp.refund = estorna;
    const row = () => db.paymentRefund.findFirstOrThrow({ where: { paymentId: pay.id } });
    return { mp, o, pay, ext, r, row };
  }

  it("estorno: conjunto cheio por 10 s depois da resposta: o resultado do provedor é gravado, com um POST só", async () => {
    const { mp, pay, r, row } = await estornoCom(10_000);
    expect(r.fim).toBe("respondeu");
    expect(r.v).toMatchObject({ status: "succeeded" });
    expect(await row()).toMatchObject({ status: "succeeded", providerRefundIdSource: "post_response" });
    expect((await row()).providerRefundId).toBeTruthy();
    expect((await db.payment.findUniqueOrThrow({ where: { id: pay.id } })).status).toBe("refunded");
    expect(await db.auditLog.count({ where: { action: "refund.succeeded", after: { path: ["refundId"], equals: (await row()).id } } })).toBe(1);
    expect(mp.posts).toBe(1);
  }, 90_000);

  // `ok`: o provedor devolveu o dinheiro · `http_401`: o provedor não executou nada (a loja não sabe disso)
  it.each([["ok", "refunded"], ["http_401", "approved"]] as const)("estorno (provedor: %s), conjunto cheio o tempo todo: sem resultado gravado, reservado, um POST só", async (modo, segundoOProvedor) => {
    const { mp, o, pay, ext, r, row } = await estornoCom(undefined, modo);
    const pagamento = async () => (await db.payment.findUniqueOrThrow({ where: { id: pay.id } })).status;
    expect(r.fim).toBe("erro");
    expect((await row()).status).toBe("processing");
    expect(await pagamento()).toBe("approved");
    await Refunds.reconcileRefund((await row()).id, { trigger: "job", now: later(60) });
    expect((await row()).status).toBe("processing");   // sem o id do estorno: continua reservado, para conferência humana
    expect(await pagamento()).toBe("approved");
    // a conciliação soma o que viu no provedor e não identificou: reserva de sobra, nunca de menos
    expect((await Refunds.paymentExposure(db, pay.id)).exposure).toBeGreaterThanOrEqual(10_000);
    await expect(Refunds.requestRefund(admin, { orderId: o.orderId, paymentId: pay.id, reason: "adjustment", idempotencyKey: `r230b-2-${ext}` })).rejects.toThrow(/Não há (valor disponível|pagamento aprovado)/);
    expect(mp.posts).toBe(1);
    expect((await row()).status).toBe("processing");
    // a 2ª tentativa consulta o provedor antes de tudo: o pagamento só vira "estornado" se o dinheiro saiu de fato
    expect(await pagamento()).toBe(segundoOProvedor);
  }, 90_000);

  it("aviso do provedor: erro na primeira entrega; no reenvio, um efeito só", async () => {
    const fake = new FakeCheckoutPro();
    CS.setCheckoutProForTests({ gateway: fake, env: ON, observed: SIM_OBSERVED, contracts: null });
    Pay.setGatewayForTests(new RefundMP()); Pay.setCheckoutProObservableForTests(true);
    const o = await orderFor(cliente, EMAIL, "awaiting_payment");
    await CS.openCheckoutSession(o.orderId);
    const id = fake.pay(fake.prefs.at(-1)!);
    const aviso = () => Pay.handleWebhook("teste", {}, JSON.stringify({ type: "payment", data: { id } }), { "data.id": id });
    const passo = depoisDaResposta();
    fake.afterReadBarrier = async () => { fake.afterReadBarrier = null; await passo.encherAgora(); };
    const r = await passo.correr(aviso);
    expect(r.fim).toBe("erro");   // a rota responde 500 e o provedor reenvia
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("awaiting_payment");
    expect(await aviso()).toMatchObject({ httpStatus: 200, processed: true });
    await aviso();
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("paid");
    expect(await db.payment.count({ where: { orderId: o.orderId } })).toBe(1);
    expect(await db.auditLog.count({ where: { entityId: o.orderId, action: "email.sent.payment_approved" } })).toBe(1);
  }, 90_000);
});

describe("R-230b — tarefas e renovação do Mercado Livre", () => {
  it("renovação: sem conexão, o Mercado Livre nem é chamado", async () => {
    let chamadas = 0;
    const renova = () => mercadoLivreTokenStore().withRefreshLock(async () => { chamadas += 1; });
    const solta = await encher();
    const r = await corre(renova());
    await solta();
    expect(r.fim).toBe("erro");
    expect(chamadas).toBe(0);
    await renova();
    expect(chamadas).toBe(1);
  }, 60_000);

  it("tarefa longa: termina com erro em vez de ficar presa, e a rodada seguinte funciona", async () => {
    let cheia = true;
    const job = { name: "r230b", lockKey: 99_230, everySeconds: 1, run: async () => {
      if (!cheia) return db.order.count();
      const solta = await encher(POOL - 1);   // a própria trava da tarefa já ocupa uma
      try { return await db.order.count(); } finally { await solta(); }
    } };
    const r = await corre(runWithLock(job));
    expect(r.fim).toBe("respondeu");
    expect(r.v).toMatchObject({ status: "error" });
    cheia = false;
    expect(await runWithLock(job)).toMatchObject({ status: "ok" });
  }, 60_000);
});

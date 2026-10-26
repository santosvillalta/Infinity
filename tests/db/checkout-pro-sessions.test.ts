/**
 * Checkout Pro — 1ª entrega: modelo de SESSÕES (banco `_test`, serviços reais, gateway de Checkout Pro SIMULADO).
 * Invariantes: desligado por padrão; no máximo UMA sessão que bloqueia por pedido e nunca junto com cobrança direta viva;
 * POST único gravado antes; só "não saiu" vira `failed`; `unknown` só se resolve pela descoberta; ambiente ESPERADO ≠ `live_mode`
 * observado; prazo vencido continua bloqueando (K2); estoque de 30 min sem extensão. Valores de K6 aqui são SIMULADOS.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { customer, orderFor, raceOnOrderLock, setupStore, ctx } from "./helpers/stage25";
import { FakeCheckoutPro } from "./helpers/fake-checkout-pro";
import { FakeMP } from "./helpers/fake-mp";
import * as Pay from "@/modules/payments/payments.service";
import * as CS from "@/modules/payments/checkout-sessions.service";
import { BLOCKING_SESSION_STATES, CHECKOUT_SESSION_STATES, EXTERNAL_CONTRACTS, checkoutProConfig } from "@config/checkout-pro";
import { parseEnv } from "@config/env";
import { getOrderConfirmation } from "@/modules/checkout/checkout.service";

const A = { id: "", email: "ana.cps@exemplo.com" };
const ACCOUNT = "123456";
const SIM_OBSERVED = { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } };   // K6 SIMULADO
const ON = { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation" as const, MP_EXPECTED_ACCOUNT_ID: ACCOUNT };
let fake: FakeCheckoutPro;
const order = () => orderFor(A.id, A.email, "awaiting_payment");
const sessions = (orderId: string) => db.checkoutSession.findMany({ where: { orderId }, orderBy: { createdAt: "asc" } });
const later = (min: number, from = new Date()) => new Date(from.getTime() + min * 60_000);
const reservations = (orderId: string) => db.stockReservation.findMany({ where: { orderId }, orderBy: { createdAt: "asc" }, select: { id: true, status: true, expiresAt: true } });
const sqlError = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return (e as Error).message; } };
/** Tira da fila do job as sessões pendentes de OUTROS testes (o job é global). */
const parkOthers = (keep: string) => db.$executeRaw`UPDATE checkout_sessions SET next_reconcile_at = now() + interval '1 year' WHERE id <> ${keep}::uuid AND state = 'unknown'`;

beforeAll(async () => { await truncateAll(); await setupStore(); A.id = await customer(A.email); }, 120_000);
beforeEach(() => {
  fake = new FakeCheckoutPro();
  CS.setCheckoutProForTests({ gateway: fake, env: ON, observed: SIM_OBSERVED, contracts: null });
});
/** Contratos como eram antes da prova de K1/K6 (25/10/2026): o BLOQUEIO sem prova continua testado. */
const UNPROVEN = Object.fromEntries(Object.keys(EXTERNAL_CONTRACTS).map((k) => [k, { proven: false }])) as never;
afterAll(async () => { CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); await truncateAll(); await db.$disconnect(); });

describe("1 — desligado por padrão; ligar exige configuração explícita; sem adapter real (K1)", () => {
  it("padrão do ambiente: desligado, sem ambiente/conta esperados", () => {
    const e = parseEnv({ NODE_ENV: "test" });
    expect(e.CHECKOUT_PRO_ENABLED).toBe(false);
    expect(CS.checkoutProSetup(e)).toEqual({ enabled: false, reason: "disabled" });
    expect(CS.checkoutProSetup({ ...e, CHECKOUT_PRO_ENABLED: true })).toEqual({ enabled: false, reason: "expected_environment_missing" });
    expect(CS.checkoutProSetup({ ...e, CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "production" })).toEqual({ enabled: false, reason: "expected_account_missing" });
    expect(() => parseEnv({ NODE_ENV: "test", MP_EXPECTED_ACCOUNT_ID: "APP_USR-123" })).toThrow();   // id numérico, nunca credencial
  });
  it("desligado: recusa sem gravar nada e sem chamar o gateway", async () => {
    CS.setCheckoutProForTests({ env: { CHECKOUT_PRO_ENABLED: false } });
    const o = await order();
    await expect(CS.openCheckoutSession(o.orderId)).rejects.toBeInstanceOf(CS.CheckoutProDisabledError);
    expect(await sessions(o.orderId)).toHaveLength(0);
    expect(fake.calls + fake.accountCalls).toBe(0);
  });
  it("adapter REAL: homologação sem credencial → indisponível; produção sem K1/K6 comprovados → bloqueada (nada gravado)", async () => {
    CS.setCheckoutProForTests({ gateway: null });
    const o = await order();
    await expect(CS.openCheckoutSession(o.orderId)).rejects.toMatchObject({ reason: "gateway_not_configured" });
    CS.setCheckoutProForTests({ env: { ...ON, MP_EXPECTED_ENVIRONMENT: "production" }, contracts: UNPROVEN });
    await expect(CS.openCheckoutSession(o.orderId)).rejects.toMatchObject({ reason: "production_blocked:K1,K6" });
    expect(() => CS.checkoutProGatewayFor("production")).toThrow(CS.ExternalContractNotProvenError);
    expect(CS.contractAllows("K1", "homologation")).toBe(true);           // a homologação existe para comprovar K1/K6
    expect(CS.contractAllows("K2", "homologation")).toBe(false);          // K2–K5 bloqueiam nos dois ambientes
    expect(await sessions(o.orderId)).toHaveLength(0);
  });
  it("gateway de TESTE (fixture): recusado em produção; fora dela é o simulado de arquivos, nunca o real", () => {
    CS.setCheckoutProForTests({ gateway: null, env: { ...ON, CHECKOUT_PRO_GATEWAY_MODE: "fixture" } });
    const saved = { NODE_ENV: process.env.NODE_ENV, APP_ENV: process.env.APP_ENV };
    const setEnv = (k: "NODE_ENV" | "APP_ENV", v: string | undefined) => { if (v === undefined) delete (process.env as Record<string, string | undefined>)[k]; else (process.env as Record<string, string | undefined>)[k] = v; };
    try {
      setEnv("NODE_ENV", "production"); setEnv("APP_ENV", "production");
      for (const envName of ["homologation", "production"] as const) {
        const err = (() => { try { CS.checkoutProGatewayFor(envName); return null; } catch (e) { return e; } })();
        expect(err).toBeInstanceOf(CS.CheckoutProDisabledError);
        expect(err).toMatchObject({ reason: "fixture_refused_in_production" });
      }
      setEnv("NODE_ENV", "test"); setEnv("APP_ENV", saved.APP_ENV);
      expect(CS.checkoutProGatewayFor("homologation").id).toBe("fixture");
    } finally { setEnv("NODE_ENV", saved.NODE_ENV); setEnv("APP_ENV", saved.APP_ENV); }
  });
  it("K1 e K6 comprovados com o MP real (25/10/2026, K1_K6_COMPROVADOS.md); os outros contratos NÃO; encerramento comprovado bloqueado por K2", async () => {
    expect(Object.entries(EXTERNAL_CONTRACTS).filter(([, c]) => c.proven).map(([k]) => k)).toEqual(["K1", "K6"]);
    // valores observados com a credencial de PRODUÇÃO (a única da loja); homologação com contas de teste nunca observada
    expect(checkoutProConfig.observedByEnvironment).toEqual({ homologation: { liveMode: null, isTest: null }, production: { liveMode: true, isTest: false } });
    expect(CS.productionBlockers("production", EXTERNAL_CONTRACTS, checkoutProConfig.observedByEnvironment)).toEqual([]);
    expect(CS.productionBlockers("production", UNPROVEN, checkoutProConfig.observedByEnvironment)).toEqual(["K1", "K6"]);
    expect(CS.productionBlockers("production", EXTERNAL_CONTRACTS, { ...checkoutProConfig.observedByEnvironment, production: { liveMode: true, isTest: null } })).toEqual(["K6_values"]);
    const err = await CS.closeCheckoutSessionProven().catch((e) => e);
    expect(err).toBeInstanceOf(CS.ExternalContractNotProvenError);
    expect(err.contract).toBe("K2");
    expect(checkoutProConfig.methods).toEqual(["credit_card", "pix"]);
    expect(checkoutProConfig.termMinutes).toBe(30);
  });
});

describe("2 — abertura normal e reaproveitamento", () => {
  it("UM POST com chave/referência da sessão; link entregue; prazo de 30 min; reserva NÃO estendida; boleto fora", async () => {
    const o = await order();
    const before = await reservations(o.orderId);
    const now = new Date();
    const v = await CS.openCheckoutSession(o.orderId, { now });
    const [s] = await sessions(o.orderId);
    expect(v).toMatchObject({ sessionId: s.id, state: "open", reused: false, checkoutUrl: fake.prefs[0].checkoutUrl });
    expect(s).toMatchObject({ state: "open", idempotencyKey: `cps-${s.id}`, externalReference: `INFS-${o.orderNumber}-${s.id}`, envCheck: "match",
      expectedEnvironment: "homologation", expectedAccountId: ACCOUNT, observedCollectorId: ACCOUNT, observedLiveMode: null, methods: ["credit_card", "pix"] });
    // prazo = reserva ATIVA do pedido (criada no checkout, instantes antes) — nunca além dela (revisão do PR #9)
    const held = Math.min(...before.filter((r) => r.status === "active").map((r) => r.expiresAt.getTime()));
    expect(s.termEndsAt.getTime()).toBe(Math.min(later(30, now).getTime(), held));
    expect(fake.calls).toBe(1);
    expect(fake.prefs[0].input).toMatchObject({ idempotencyKey: s.idempotencyKey, externalReference: s.externalReference, amountCents: s.amountCents, methods: ["credit_card", "pix"] });
    expect(fake.accountCalls).toBe(1);                                                   // conta conferida ANTES do POST
    expect(await reservations(o.orderId)).toEqual(before);                               // nada estendido nem duplicado
  });
  it("cliques repetidos: mesma sessão, nenhum POST novo", async () => {
    const o = await order();
    const a = await CS.openCheckoutSession(o.orderId);
    const b = await CS.openCheckoutSession(o.orderId);
    expect(b).toMatchObject({ sessionId: a.sessionId, reused: true, checkoutUrl: a.checkoutUrl });
    expect(fake.calls).toBe(1);
    expect(await sessions(o.orderId)).toHaveLength(1);
  });
  it("CONCORRÊNCIA: duas aberturas simultâneas (POST lento) → uma sessão, um POST", async () => {
    const o = await order();
    fake.modes = ["hang"];
    const p1 = CS.openCheckoutSession(o.orderId);
    while (!fake.hangs.length) await new Promise((r) => setTimeout(r, 10));
    const p2 = await CS.openCheckoutSession(o.orderId);                                     // primeira ainda no POST
    expect(p2).toMatchObject({ state: "creating", reused: true, checkoutUrl: null });
    fake.hangs.shift()!();
    const r1 = await p1;
    expect(r1).toMatchObject({ state: "open", sessionId: p2.sessionId });
    expect(fake.calls).toBe(1);
    expect(await sessions(o.orderId)).toHaveLength(1);
  });
  it("CONCORRÊNCIA determinística: outra transação cria a sessão enquanto esta espera o lock do pedido → reaproveita", async () => {
    const o = await order();
    const { result, blockedBeforeRelease } = await raceOnOrderLock(o.orderId,
      (tx) => tx.$executeRaw`INSERT INTO checkout_sessions (id, order_id, gateway, amount_cents, methods, idempotency_key, external_reference, expected_environment, expected_account_id, term_ends_at)
        SELECT gen_random_uuid(), id, 'teste-cp', total_cents, ARRAY['pix'], 'k-' || id, 'r-' || id, 'homologation', ${ACCOUNT}, now() + interval '30 minutes' FROM orders WHERE id = ${o.orderId}::uuid`,
      () => CS.openCheckoutSession(o.orderId));
    expect(blockedBeforeRelease).toBe(true);
    expect(result.ok && result.v).toMatchObject({ reused: true, state: "creating" });
    expect(fake.calls).toBe(0);
  });
});

describe("3 — falhas da criação", () => {
  it("requisição comprovadamente NÃO enviada → failed; nova abertura cria sessão nova (chave nova)", async () => {
    const o = await order();
    fake.modes = ["not_sent"];
    const v = await CS.openCheckoutSession(o.orderId);
    expect(v).toMatchObject({ state: "failed", checkoutUrl: null });
    const v2 = await CS.openCheckoutSession(o.orderId);
    expect(v2).toMatchObject({ state: "open", reused: false });
    const all = await sessions(o.orderId);
    expect(all.map((s) => s.state)).toEqual(["failed", "open"]);
    expect(all[0].failureCode).toBe("not_sent_refused");
    expect(new Set(all.map((s) => s.idempotencyKey)).size).toBe(2);
  });
  it("PREFERÊNCIA CRIADA e resposta perdida → unknown; reabrir NÃO faz POST, só consulta; descoberta anexa e abre", async () => {
    const o = await order();
    fake.modes = ["exec_timeout"];
    const v = await CS.openCheckoutSession(o.orderId);
    expect(v).toMatchObject({ state: "unknown", checkoutUrl: null });
    expect(fake.prefs).toHaveLength(1);                                                   // existe no "Mercado Pago"
    fake.searchLag = true;                                                                // busca ainda não indexou
    const v2 = await CS.openCheckoutSession(o.orderId);
    expect(v2).toMatchObject({ sessionId: v.sessionId, state: "unknown", reused: true });
    expect(fake.calls).toBe(1);
    fake.searchLag = false;
    await parkOthers(v.sessionId);
    const r = await CS.reconcilePendingCheckoutSessions(later(5));
    expect(r.attached).toBe(1);
    const [s] = await sessions(o.orderId);
    expect(s).toMatchObject({ state: "open", preferenceId: fake.prefs[0].preferenceId, lastReconcileCode: "found" });
    expect(fake.calls).toBe(1);                                                           // nunca uma 2ª preferência
  });
  it("revisão do PR #9: `creating` antigo (processo caiu durante o POST) → `unknown` pelo job E entra na descoberta de cobranças", async () => {
    const o = await order();
    const total = (await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).totalCents;
    const id = randomUUID();
    await db.checkoutSession.create({ data: { id, orderId: o.orderId, gateway: fake.id, state: "creating", amountCents: total, methods: ["credit_card", "pix"],
      idempotencyKey: `cps-${id}`, externalReference: `INFS-${o.orderNumber}-${id}`, expectedEnvironment: "homologation", expectedAccountId: ACCOUNT,
      termEndsAt: later(20), createdAt: later(-10) } });
    expect((await db.checkoutSession.findUniqueOrThrow({ where: { id } })).nextDiscoveryAt).toBeNull();
    await parkOthers(id);
    expect(await CS.reconcileCheckoutSession(id, { trigger: "job" })).toMatchObject({ status: "unknown" });
    const s = await db.checkoutSession.findUniqueOrThrow({ where: { id } });
    expect(s).toMatchObject({ state: "unknown", failureCode: "stale_creating" });
    expect(s.nextDiscoveryAt).not.toBeNull();                                             // antes: null → a descoberta nunca olhava
  });
  it("busca nunca encontra: continua unknown PARA SEMPRE (nunca failed), bloqueia nova sessão e nova cobrança direta", async () => {
    const o = await order();
    fake.modes = ["lost_before"];                                                         // pode nem ter criado — não prova nada
    const v = await CS.openCheckoutSession(o.orderId);
    expect(v.state).toBe("unknown");
    await parkOthers(v.sessionId);
    let t = new Date();
    for (let i = 0; i < checkoutProConfig.reconcile.maxAutoAttempts + 3; i++) {
      t = later(400, t);
      await CS.reconcileCheckoutSession(v.sessionId, { trigger: "job", now: t });
    }
    const [s] = await sessions(o.orderId);
    expect(s).toMatchObject({ state: "unknown", lastReconcileCode: "not_found_yet" });
    expect(s.reconcileAttempts).toBeGreaterThan(checkoutProConfig.reconcile.maxAutoAttempts);
    expect((await CS.openCheckoutSession(o.orderId)).reused).toBe(true);
    // cobrança direta (R-37) também bloqueada: com o Checkout Pro ligado o serviço recusa; desligado DEPOIS, o trigger recusa
    const mp = new FakeMP(); Pay.setGatewayForTests(mp);
    await expect(Pay.payOrder({ orderId: o.orderId, method: "pix" })).rejects.toBeInstanceOf(Pay.PaymentUnavailableError);
    CS.setCheckoutProForTests({ env: { ...ON, CHECKOUT_PRO_ENABLED: false } });
    expect(await sqlError(Pay.payOrder({ orderId: o.orderId, method: "pix" }))).toMatch(/payment_blocked_by_checkout_session/);
    expect(mp.calls).toBe(0);
    expect(await db.payment.count({ where: { orderId: o.orderId } })).toBe(0);
  });
  it("MP recusou a criação (HTTP 400, compra-teste de 25/10) → unknown sem link; a auditoria guarda o código e a mensagem LIMPOS do MP", async () => {
    const o = await order();
    fake.modes = ["reject_400"];
    const v = await CS.openCheckoutSession(o.orderId);
    expect(v).toMatchObject({ state: "unknown", checkoutUrl: null });
    const [s] = await sessions(o.orderId);
    expect(s).toMatchObject({ state: "unknown", preferenceId: null, failureCode: "http_400" });
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "checkout_session.create.unknown", entityId: s.id } });
    expect(a.after).toMatchObject({ code: "http_400", providerError: { error: "bad_request", message: "payment_methods inválido", causes: [{ code: "4037", description: null }] } });
  });
  it("mais de uma preferência com a referência → não escolhe; busca fora do ar → nada muda", async () => {
    const o = await order();
    fake.modes = ["exec_500"];
    const v = await CS.openCheckoutSession(o.orderId);
    const [s0] = await sessions(o.orderId);
    fake.extraSearch = [{ preferenceId: "pref-intrusa", externalReference: s0.externalReference, checkoutUrl: "https://x.invalid", liveMode: false, collectorId: ACCOUNT, siteId: "MLB" }];
    expect(await CS.reconcileCheckoutSession(v.sessionId, { trigger: "manual", now: later(1) })).toEqual({ status: "unknown", code: "multiple_found" });
    fake.extraSearch = []; fake.searchDown = true;
    expect(await CS.reconcileCheckoutSession(v.sessionId, { trigger: "manual", now: later(2) })).toEqual({ status: "unknown", code: "query_timeout" });
    expect((await sessions(o.orderId))[0]).toMatchObject({ state: "unknown", preferenceId: null });
  });
  it("processo caiu entre gravar e responder (creating antigo) → job trata como unknown e descobre", async () => {
    const o = await order();
    fake.modes = ["hang"];
    const pending = CS.openCheckoutSession(o.orderId);
    while (!fake.hangs.length) await new Promise((r) => setTimeout(r, 10));
    const [s] = await sessions(o.orderId);
    expect(s.state).toBe("creating");
    await parkOthers(s.id);
    expect(await CS.reconcileCheckoutSession(s.id, { trigger: "job", now: later(1) })).toMatchObject({ status: "skipped" });   // ainda não é antigo
    const r = await CS.reconcileCheckoutSession(s.id, { trigger: "job", now: later(5) });
    expect(r).toEqual({ status: "unknown", code: "not_found_yet" });                       // POST ainda pendurado: nada criado ainda
    fake.hangs.shift()!();
    expect(await pending).toMatchObject({ state: "open" });                                // resposta tardia completa a partir de unknown
    expect((await sessions(o.orderId))).toHaveLength(1);
    expect(fake.calls).toBe(1);
  });
});

describe("4 — conta e ambiente: configuração ESPERADA × valores OBSERVADOS", () => {
  it("conta das credenciais diferente da esperada → nenhum POST; sessão failed (nada saiu)", async () => {
    const o = await order();
    fake.account = { accountId: "999", siteId: "MLB" };
    const err = await CS.openCheckoutSession(o.orderId).catch((e) => e);
    expect(err).toBeInstanceOf(CS.CheckoutProDisabledError);
    expect(fake.calls).toBe(0);
    expect((await sessions(o.orderId))[0]).toMatchObject({ state: "failed", failureCode: "account_mismatch", envCheck: "mismatch", preferenceId: null });
  });
  it("site ausente ou consulta da conta fora do ar → não verificável → nenhum POST", async () => {
    const o = await order();
    fake.account = { accountId: ACCOUNT, siteId: null };
    await expect(CS.openCheckoutSession(o.orderId)).rejects.toMatchObject({ reason: "account_unverified" });
    fake.account = "down";
    await expect(CS.openCheckoutSession(o.orderId)).rejects.toMatchObject({ reason: "account_unverified" });
    expect(fake.calls).toBe(0);
    expect((await sessions(o.orderId)).map((s) => s.failureCode)).toEqual(["site_missing", "account_query_timeout"]);
  });
  it("preferência criada com collector diferente → env_mismatch: SEM link, continua bloqueando (não é falha)", async () => {
    const o = await order();
    fake.collectorId = "999";
    const v = await CS.openCheckoutSession(o.orderId);
    expect(v).toMatchObject({ state: "env_mismatch", checkoutUrl: null });
    const [s] = await sessions(o.orderId);
    expect(s).toMatchObject({ envCheck: "mismatch", envCheckDetail: "collector_mismatch", checkoutUrl: null, preferenceId: fake.prefs[0].preferenceId, observedCollectorId: "999" });
    expect(await CS.openCheckoutSession(o.orderId)).toMatchObject({ reused: true, checkoutUrl: null });
    expect(fake.calls).toBe(1);
  });
  it("homologação com K6 real (null): abre — o recurso da preferência não traz live_mode; a BUSCA traz e só registra", async () => {
    CS.setCheckoutProForTests({ observed: null });                                         // configuração real do repositório
    const o = await order();
    fake.modes = ["exec_timeout"];                                                         // força a descoberta pela BUSCA
    const v = await CS.openCheckoutSession(o.orderId);
    await CS.reconcileCheckoutSession(v.sessionId, { trigger: "manual", now: later(1) });
    expect((await sessions(o.orderId))[0]).toMatchObject({ state: "open", envCheck: "match", observedLiveMode: false });
  });
  it("site da preferência divergente ou link fora dos hosts aceitos → env_mismatch sem link", async () => {
    const o = await order();
    fake.siteId = "MLA";
    expect(await CS.openCheckoutSession(o.orderId)).toMatchObject({ state: "env_mismatch", checkoutUrl: null });
    const o2 = await order();
    fake.siteId = "MLB"; fake.checkoutHost = "evil.example.com";
    expect(await CS.openCheckoutSession(o2.orderId)).toMatchObject({ state: "env_mismatch", checkoutUrl: null });
    expect((await sessions(o2.orderId))[0]).toMatchObject({ envCheck: "unverified", envCheckDetail: "checkout_url_not_allowed" });
  });
  it("ambiente esperado NÃO determina live_mode/is_test: a regra é o valor HOMOLOGADO por ambiente (puro)", () => {
    const hom = { environment: "homologation" as const, accountId: ACCOUNT, siteId: "MLB" };
    const prod = { ...hom, environment: "production" as const };
    const pref = (liveMode: boolean | null) => ({ collectorId: ACCOUNT, siteId: "MLB", liveMode });
    // se a homologação observar live_mode = true com a conta de teste, é esse valor que vale — não "homologação ⇒ false"
    const homTrue = { homologation: { liveMode: true, isTest: true }, production: { liveMode: true, isTest: false } };
    expect(CS.evaluatePreference(hom, pref(true), homTrue)).toEqual({ check: "match", detail: "ok" });
    expect(CS.evaluatePreference(hom, pref(false), homTrue)).toEqual({ check: "mismatch", detail: "live_mode_mismatch" });
    expect(CS.evaluatePreference(prod, pref(false), SIM_OBSERVED)).toEqual({ check: "mismatch", detail: "live_mode_mismatch" });
    expect(CS.evaluatePreference(prod, pref(null), SIM_OBSERVED)).toEqual({ check: "match", detail: "ok" });   // campo ausente no recurso
    expect(CS.evaluatePreference(prod, pref(true), checkoutProConfig.observedByEnvironment)).toEqual({ check: "match", detail: "ok" });
    expect(CS.evaluatePreference(prod, pref(false), checkoutProConfig.observedByEnvironment)).toEqual({ check: "mismatch", detail: "live_mode_mismatch" });
    expect(CS.evaluatePreference(prod, { collectorId: null, siteId: "MLB", liveMode: true }, SIM_OBSERVED)).toEqual({ check: "unverified", detail: "collector_missing" });
    expect(CS.evaluatePreference(prod, { collectorId: "1", siteId: "MLB", liveMode: null }, SIM_OBSERVED)).toEqual({ check: "mismatch", detail: "collector_mismatch" });
    // observação de cobrança/merchant order: sem valor homologado, só a homologação aceita (registrado, nunca adotado)
    expect(CS.evaluateObservedEnvironment("homologation", { liveMode: true, isTest: true }, checkoutProConfig.observedByEnvironment))
      .toMatchObject({ check: "unverified", allowed: true, detail: "live_mode_not_homologated,is_test_not_homologated" });
    // produção com os valores comprovados: só live_mode=true e is_test=false liga; outro valor ou ausente = retido
    expect(CS.evaluateObservedEnvironment("production", { liveMode: true, isTest: false }, checkoutProConfig.observedByEnvironment)).toMatchObject({ check: "match", allowed: true });
    expect(CS.evaluateObservedEnvironment("production", { liveMode: false }, checkoutProConfig.observedByEnvironment)).toMatchObject({ check: "mismatch", allowed: false });
    expect(CS.evaluateObservedEnvironment("production", { isTest: true }, checkoutProConfig.observedByEnvironment)).toMatchObject({ check: "mismatch", allowed: false });
    expect(CS.evaluateObservedEnvironment("production", { liveMode: null }, checkoutProConfig.observedByEnvironment)).toMatchObject({ check: "unverified", allowed: false });
    expect(CS.evaluateObservedEnvironment("production", { liveMode: true, isTest: true }, SIM_OBSERVED)).toMatchObject({ check: "mismatch", allowed: false, detail: "is_test_mismatch" });
    expect(CS.evaluateObservedEnvironment("homologation", { liveMode: true }, SIM_OBSERVED)).toMatchObject({ check: "mismatch", allowed: false });
    expect(CS.evaluateAccount(hom, { accountId: ACCOUNT, siteId: "MLA" })).toEqual({ check: "mismatch", detail: "site_mismatch" });
  });
});

describe("5 — prazo vencido continua bloqueando (K2); sem substituição", () => {
  it("open → term_elapsed: link deixa de ser entregue; nenhuma sessão nova; encerramento comprovado recusado", async () => {
    const o = await order();
    const v = await CS.openCheckoutSession(o.orderId);
    expect(CS.deliverableUrl(await db.checkoutSession.findUniqueOrThrow({ where: { id: v.sessionId } }), later(31))).toBeNull();
    expect(await CS.markElapsedCheckoutSessions(later(31))).toBeGreaterThanOrEqual(1);
    expect((await sessions(o.orderId))[0].state).toBe("term_elapsed");
    const again = await CS.openCheckoutSession(o.orderId, { now: later(32) });
    expect(again).toMatchObject({ sessionId: v.sessionId, state: "term_elapsed", reused: true, checkoutUrl: null });
    expect(fake.calls).toBe(1);
    await expect(CS.closeCheckoutSessionProven()).rejects.toMatchObject({ contract: "K2" });
    expect(await CS.checkoutSessionAttentionCounts()).toMatchObject({ termElapsed: expect.any(Number) });
  });
});

describe("6 — exclusão mútua com a cobrança direta (R-37) e estoque", () => {
  it("revisão do PR #9: prazo do link = reserva ATIVA (nunca além); a tela mostra o MESMO horário; reserva terminando → nada abre", async () => {
    const o = await order();
    const soon = later(10);
    await db.stockReservation.updateMany({ where: { orderId: o.orderId, status: "active" }, data: { expiresAt: soon } });
    expect((await CS.openCheckoutSession(o.orderId)).state).toBe("open");
    const [s] = await sessions(o.orderId);
    expect(s.termEndsAt.getTime()).toBe(soon.getTime());                                  // antes: abertura + 30 min (até 30 min além da reserva)
    const input = fake.prefs.at(-1)!.input;
    expect(input.termEndsAt.getTime()).toBe(soon.getTime());
    expect(input.pixExpiresAt.getTime()).toBe(soon.getTime() + (checkoutProConfig.pixExpirationMinutes - checkoutProConfig.termMinutes) * 60_000);
    const pub = await CS.getCheckoutProPublicState(o.orderId);
    expect(pub.session!.termEndsAt.getTime()).toBe((await getOrderConfirmation(o.orderId))!.reservationExpiresAt!.getTime());
    // terminando em 2 min (< minTermSeconds = 5 min): nenhuma sessão, nenhuma chamada ao Mercado Pago, mensagem com o horário
    const o2 = await order();
    const ending = later(2);
    await db.stockReservation.updateMany({ where: { orderId: o2.orderId, status: "active" }, data: { expiresAt: ending } });
    const calls = fake.calls + fake.accountCalls;
    const err = await CS.openCheckoutSession(o2.orderId).catch((e: Error) => e);
    expect(err).toBeInstanceOf(CS.ReservationEndingError);
    expect((err as Error).message).toContain(`termina às ${ending.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}`);
    expect(await sessions(o2.orderId)).toHaveLength(0);
    expect(fake.calls + fake.accountCalls).toBe(calls);
  });
  it("revisão do PR #9: reserva VENCIDA mas ainda ativa (o job não passou) → liberada na hora e realocada: link de 30 min inteiros", async () => {
    const o = await order();
    const [old] = await reservations(o.orderId);
    await db.stockReservation.updateMany({ where: { orderId: o.orderId, status: "active" }, data: { expiresAt: new Date(Date.now() - 5_000) } });
    const now = new Date();
    expect((await CS.openCheckoutSession(o.orderId, { now })).state).toBe("open");     // antes: "aguarde" para sempre se o job parasse
    const after = await reservations(o.orderId);
    expect(after.find((r) => r.id === old.id)!.status).toBe("released");
    const fresh = after.filter((r) => r.status === "active");
    expect(fresh).toHaveLength(1);
    expect(fresh[0].expiresAt.getTime()).toBeGreaterThanOrEqual(later(30, now).getTime());
    const [s] = await sessions(o.orderId);
    expect(s.termEndsAt.getTime()).toBe(later(30, now).getTime());
    expect(await db.auditLog.count({ where: { action: "inventory.reservation.released.expired", entityId: old.id } })).toBe(1);
    expect(fake.prefs.at(-1)!.input.opensAt.getTime()).toBe(now.getTime());             // vigência começa na abertura
  });
  it("revisão do PR #9: reserva já LIBERADA pelo job e estoque disponível → realoca e o link vale 30 min inteiros", async () => {
    const o = await order();
    await db.stockReservation.updateMany({ where: { orderId: o.orderId, status: "active" }, data: { status: "released" } });
    const now = new Date();
    expect((await CS.openCheckoutSession(o.orderId, { now })).state).toBe("open");
    const [s] = await sessions(o.orderId);
    expect(s.termEndsAt.getTime()).toBe(later(30, now).getTime());
    expect((await reservations(o.orderId)).filter((r) => r.status === "active")).toHaveLength(1);
  });
  it("Checkout Pro LIGADO: a cobrança direta fica indisponível (sem fallback que gere outra cobrança)", async () => {
    const o = await order();
    const mp = new FakeMP(); Pay.setGatewayForTests(mp);
    await expect(Pay.payOrder({ orderId: o.orderId, method: "pix" })).rejects.toBeInstanceOf(Pay.PaymentUnavailableError);
    expect(mp.calls).toBe(0);
    expect(await db.payment.count({ where: { orderId: o.orderId } })).toBe(0);
  });
  it("cobrança direta viva (criada com o Checkout Pro desligado) → sessão recusada pelo serviço E pelo trigger", async () => {
    const o = await order();
    const mp = new FakeMP(); Pay.setGatewayForTests(mp);
    CS.setCheckoutProForTests({ env: { ...ON, CHECKOUT_PRO_ENABLED: false } });
    await Pay.payOrder({ orderId: o.orderId, method: "pix" });
    CS.setCheckoutProForTests({ env: ON });
    await expect(CS.openCheckoutSession(o.orderId)).rejects.toBeInstanceOf(CS.LivePaymentAttemptError);
    expect(await sqlError(db.$executeRaw`INSERT INTO checkout_sessions (id, order_id, gateway, amount_cents, methods, idempotency_key, external_reference, expected_environment, expected_account_id, term_ends_at)
      VALUES (gen_random_uuid(), ${o.orderId}::uuid, 'x', 100, ARRAY['pix'], ${randomUUID()}, ${randomUUID()}, 'homologation', '1', now())`)).toMatch(/checkout_session_conflicts_live_payment/);
    expect(fake.calls + fake.accountCalls).toBe(0);
  });
  it("CORRIDA no banco: cobrança direta gravada enquanto a sessão espera o lock do pedido → sessão recusada (um caminho só)", async () => {
    const o = await order();
    const { result, blockedBeforeRelease } = await raceOnOrderLock(o.orderId,
      (tx) => tx.$executeRaw`INSERT INTO payments (id, order_id, gateway, method, status, amount_cents, creation_status, external_id, updated_at)
        VALUES (gen_random_uuid(), ${o.orderId}::uuid, 'teste', 'pix', 'pending', 100, 'created', ${`race-${o.orderId}`}, now())`,
      () => CS.openCheckoutSession(o.orderId));
    expect(blockedBeforeRelease).toBe(true);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.e).toBeInstanceOf(CS.LivePaymentAttemptError);
    expect(await db.checkoutSession.count({ where: CS.blockingSessionWhere(o.orderId) })).toBe(0);
    expect(fake.calls).toBe(0);
  });
  it("sem estoque para realocar → nenhuma sessão, nenhum POST", async () => {
    const o = await order();
    await db.stockReservation.updateMany({ where: { orderId: o.orderId }, data: { status: "released" } });
    await db.inventoryMovement.create({ data: { productId: ctx.productId, type: "out", quantity: -(await stockAvailable()) } });
    try {
      await expect(CS.openCheckoutSession(o.orderId)).rejects.toBeInstanceOf(Pay.StockUnavailableForPaymentError);
      expect(await sessions(o.orderId)).toHaveLength(0);
      expect(fake.calls).toBe(0);
    } finally {
      await db.inventoryMovement.create({ data: { productId: ctx.productId, type: "in_", quantity: 100_000 } });
    }
  });
  it("pedido que não aguarda pagamento → recusado", async () => {
    const o = await orderFor(A.id, A.email, "paid");
    await expect(CS.openCheckoutSession(o.orderId)).rejects.toThrow(/não está aguardando pagamento/);
  });
});

describe("7 — barreiras do banco (2ª linha)", () => {
  const insert = (orderId: string, cols: Record<string, string> = {}) => {
    const all: Record<string, string> = { id: "gen_random_uuid()", order_id: `'${orderId}'::uuid`, gateway: "'x'", amount_cents: "100", methods: "ARRAY['pix']",
      idempotency_key: `'${randomUUID()}'`, external_reference: `'${randomUUID().slice(0, 30)}'`, expected_environment: "'homologation'", expected_account_id: "'1'", term_ends_at: "now()", ...cols };
    return db.$executeRawUnsafe(`INSERT INTO checkout_sessions (${Object.keys(all).join(",")}) VALUES (${Object.values(all).join(",")})`);
  };
  it("estados/transições inválidos, boleto, link sem conferência, apagar e mudar identidade são recusados", async () => {
    expect([...CHECKOUT_SESSION_STATES].sort()).toEqual(["closed_proven", "creating", "env_mismatch", "failed", "open", "term_elapsed", "unknown"]);
    expect([...BLOCKING_SESSION_STATES]).not.toContain("failed");
    const o = await order();
    expect(await sqlError(insert(o.orderId, { methods: "ARRAY['pix','boleto']" }))).toMatch(/check constraint/i);
    expect(await sqlError(insert(o.orderId, { state: "'open'" }))).toMatch(/checkout_session_must_start_creating/);
    await insert(o.orderId);
    expect(await sqlError(insert(o.orderId))).toMatch(/checkout_sessions_one_blocking_uq/);
    const [s] = await sessions(o.orderId);
    const upd = (set: string) => sqlError(db.$executeRawUnsafe(`UPDATE checkout_sessions SET ${set} WHERE id = '${s.id}'`));
    expect(await upd(`state = 'open', preference_id = 'p-${s.id}', checkout_url = 'https://x', env_check = 'mismatch'`)).toMatch(/checkout_sessions_(open|url)_ck/);
    expect(await upd(`state = 'closed_proven', closed_evidence = '{}'`)).toMatch(/invalid_transition creating -> closed_proven/);
    expect(await upd(`state = 'unknown'`)).toBeNull();
    expect(await upd(`state = 'failed', failure_code = 'x'`)).toMatch(/invalid_transition unknown -> failed/);   // ausência nunca prova
    expect(await upd(`amount_cents = 1`)).toMatch(/checkout_session_identity_immutable/);
    expect(await upd(`term_ends_at = now() + interval '1 day'`)).toMatch(/checkout_session_identity_immutable/);   // sem extensão
    expect(await upd(`state = 'open', preference_id = 'p-${s.id}', checkout_url = 'https://x', env_check = 'match'`)).toBeNull();
    expect(await upd(`preference_id = 'outra'`)).toMatch(/checkout_session_preference_immutable/);
    expect(await upd(`state = 'unknown'`)).toMatch(/invalid_transition open -> unknown/);
    expect(await upd(`state = 'term_elapsed'`)).toBeNull();
    expect(await upd(`state = 'open'`)).toMatch(/invalid_transition term_elapsed -> open/);
    expect(await upd(`state = 'closed_proven'`)).toMatch(/checkout_sessions_closed_ck/);
    expect(await sqlError(db.$executeRawUnsafe(`DELETE FROM checkout_sessions WHERE id = '${s.id}'`))).toMatch(/checkout_session_delete_forbidden/);
    // pagamento direto inserido por fora do serviço também é barrado enquanto a sessão bloqueia
    expect(await sqlError(db.payment.create({ data: { orderId: o.orderId, gateway: "x", method: "pix", amountCents: 100 } }))).toMatch(/payment_blocked_by_checkout_session/);
  });
});

async function stockAvailable() {
  const { getStock } = await import("@/modules/inventory/inventory.service");
  return (await getStock(ctx.productId)).available;
}

describe("8 — fonte única dos estados que bloqueiam (config × SQL)", () => {
  it("o índice parcial e os triggers usam exatamente BLOCKING_SESSION_STATES", async () => {
    const [{ def }] = await db.$queryRaw<{ def: string }[]>`SELECT indexdef AS def FROM pg_indexes WHERE indexname = 'checkout_sessions_one_blocking_uq'`;
    const inIndex = [...def.matchAll(/'(\w+)'::text/g)].map((m) => m[1]).sort();
    expect(inIndex).toEqual([...BLOCKING_SESSION_STATES].sort());
    const [{ src }] = await db.$queryRaw<{ src: string }[]>`SELECT prosrc AS src FROM pg_proc WHERE proname = 'payment_blocked_by_checkout_session'`;
    const inTrigger = [...src.matchAll(/'(\w+)'/g)].map((m) => m[1]).filter((s) => (CHECKOUT_SESSION_STATES as readonly string[]).includes(s)).sort();
    expect(inTrigger).toEqual([...BLOCKING_SESSION_STATES].sort());
  });
});

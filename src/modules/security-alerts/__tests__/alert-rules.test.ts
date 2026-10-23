/**
 * Alertas de segurança por e-mail ao dono (docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md) — REGRAS puras: a partir de linhas de
 * auditoria, quando avisar, o que agrupar e com que limite. Sem banco.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { alertKindOf, orderRefOf, selectAlertGroups, type AuditRow } from "../alert-rules";

const NOW = new Date("2026-10-15T15:00:00Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000);
let seq = 0;
const row = (action: string, minAgo: number, extra: Partial<AuditRow> = {}): AuditRow => ({
  id: `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`, action, actorType: "system", actorId: null, entityType: "user", entityId: null,
  before: null, after: null, ip: "203.0.113.45", userAgent: null, createdAt: ago(minAgo), ...extra });
const fail = (min: number, email = "dono@exemplo.com") => row("auth.login.failed", min, { after: { email } });
const groups = (rows: AuditRow[], last: Parameters<typeof selectAlertGroups>[1]["lastSentAt"] = {}, refundLimitCents?: number) => selectAlertGroups(rows, { now: NOW, lastSentAt: last, refundLimitCents });

describe("de qual alerta é cada linha de auditoria", () => {
  it("ações de cada tipo; chave de Empresa só quando é de Empresa; ação comum não alerta", () => {
    expect(alertKindOf("auth.login.failed", null)).toBe("login_failures");
    expect(alertKindOf("auth.login.rate_limited", null)).toBe("login_failures");
    expect(alertKindOf("auth.login.new_device", null)).toBe("new_device");
    expect(alertKindOf("refund.requested", null)).toBe("refunds");
    for (const a of ["payment.webhook.amount_mismatch", "payment.exception.opened.paid_without_stock", "checkout_session.failed_but_charged", "checkout_charge.orphan", "checkout_session.create.unknown", "refund.provider_amount_divergence"])
      expect(alertKindOf(a, null), a).toBe("payment_anomaly");
    for (const a of ["user.roles.changed", "user.created", "user.password.reset"]) expect(alertKindOf(a, null), a).toBe("role_change");
    for (const a of ["auth.mfa.locked", "auth.mfa.recovery_used", "auth.mfa.reset", "auth.mfa.reset_breakglass"]) expect(alertKindOf(a, null), a).toBe("mfa");
    for (const k of ["store.whatsapp_number", "store.email", "store.address", "store.pickup_address", "store.origin_zip", "notifications.owner_email", "notifications.alerts_email"])
      expect(alertKindOf("setting.updated", k), k).toBe("company_change");
    // M-5 da revisão do #70: nome da loja, razão social e CNPJ também são dados de Empresa (o nome vai no cabeçalho de TODO e-mail)
    for (const k of ["store.name", "store.legal_name", "store.cnpj"]) expect(alertKindOf("setting.updated", k), k).toBe("company_change");
    for (const k of ["pricing.min_margin_percent", "finance.tax_rate", "checkout.min_order_cents", null]) expect(alertKindOf("setting.updated", k as string | null), String(k)).toBeNull();
    for (const a of ["auth.login.success", "order.placed", "product.updated", "payment.exception.resolved.paid_without_stock", "email.sent.order_placed"]) expect(alertKindOf(a, null), a).toBeNull();
  });
});

describe("revisão do #70 — mais sinais que o sistema já grava (M-4, M-6)", () => {
  it("dinheiro: divergência na conferência, ambiente inesperado, estorno sem liquidação, disputa, cobrança retida e efeitos de estorno retidos", () => {
    for (const a of ["payment.attach.amount_mismatch", "checkout_session.env_mismatch", "payment.refunded.without_settlement", "checkout_charge.dispute_open", "checkout_charge.held", "payment.refund_effects_held"])
      expect(alertKindOf(a, null), a).toBe("payment_anomaly");
  });
  it("2FA e acesso: ativado, trocado, códigos de recuperação refeitos, cadastro do 2FA iniciado, sessão revogada na reautenticação, todas as sessões encerradas", () => {
    for (const a of ["auth.mfa.enabled", "auth.mfa.changed", "auth.mfa.recovery_regenerated", "auth.stepup.session_revoked", "auth.sessions.revoked_all"]) expect(alertKindOf(a, null), a).toBe("mfa");
    for (const a of ["user.deactivated", "user.activated"]) expect(alertKindOf(a, null), a).toBe("role_change");
  });
  it("código do 2FA errado na entrada: UM erro não alerta; dois, sim (um engano é normal; senha certa + código errado repetido é sinal)", () => {
    const f = (m: number) => row("auth.login.second_factor_failed", m, { entityId: "u1", after: { reason: "invalid" } });
    expect(alertKindOf("auth.login.second_factor_failed", null)).toBe("mfa");
    expect(groups([f(1)])).toEqual([]);
    expect(groups([f(1), f(2)])[0]).toMatchObject({ kind: "mfa", count: 2 });
    expect(groups([f(1), row("auth.mfa.enabled", 2, { entityId: "u1", actorId: "u1" })])[0]).toMatchObject({ kind: "mfa", count: 2 });   // com outro sinal do 2FA, alerta
  });
  it("B-3: 'salvar' sem mudar nada (valor antes = valor depois) não é alerta e não gasta a janela", () => {
    const same = row("setting.updated", 2, { entityType: "setting", entityId: "store.origin_zip", before: { value: "01001000" }, after: { value: "01001000" } });
    expect(groups([same])).toEqual([]);
    const real = row("setting.updated", 1, { entityType: "setting", entityId: "store.origin_zip", before: { value: "01001000" }, after: { value: "01001999" } });
    expect(groups([same, real])[0]).toMatchObject({ kind: "company_change", count: 1 });
  });
});

describe("login errado no painel", () => {
  it("4 falhas da mesma conta: não alerta; 5: alerta (limiar exato) com todas as falhas desde o início", () => {
    expect(groups([1, 2, 3, 4].map((m) => fail(m)))).toEqual([]);
    const g = groups([1, 2, 3, 4, 5].map((m) => fail(m)));
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ kind: "login_failures", count: 5 });
  });
  it("5 falhas em contas diferentes não somam por conta; 10 no total alertam", () => {
    const five = ["a", "b", "c", "d", "e"].map((x, i) => fail(i + 1, `${x}@exemplo.com`));
    expect(groups(five)).toEqual([]);
    const ten = Array.from({ length: 10 }, (_, i) => fail(i + 1, `u${i}@exemplo.com`));
    expect(groups(ten)[0]).toMatchObject({ kind: "login_failures", count: 10 });
  });
  it("o limiar é de uma rajada: 5 falhas espalhadas por mais de 15 min não alertam; a mesma rajada de 5 em 5 min (antiga, ainda não avisada) alerta", () => {
    expect(groups([1, 6, 11, 16, 21].map((m) => fail(m)))).toEqual([]);                    // 1 a cada 5 min: no máx. 3 dentro de 15 min
    expect(groups([20, 21, 22, 23, 24].map((m) => fail(m)))[0]).toMatchObject({ kind: "login_failures", count: 5 });   // rajada de 4 min, há 20 min, sem aviso: avisa agora
  });
  it("qualquer 'espera por excesso de tentativas' (rate_limited) alerta sozinho", () => {
    const g = groups([row("auth.login.rate_limited", 2, { after: { email: "dono@exemplo.com", limit: "conta" } })]);
    expect(g[0]).toMatchObject({ kind: "login_failures", count: 1 });
  });
  it("login que deu certo não conta", () => {
    expect(groups([1, 2, 3, 4, 5].map((m) => row("auth.login.success", m)))).toEqual([]);
  });
});

describe("agrupar contra enxurrada", () => {
  const burst = Array.from({ length: 5000 }, (_, i) => fail((i % 14) + 1));
  it("5.000 falhas → UM grupo, com a contagem; a âncora é a falha mais recente", () => {
    const g = groups(burst);
    expect(g).toHaveLength(1);
    expect(g[0]!.count).toBe(5000);
    expect(g[0]!.events[0]!.createdAt.getTime()).toBeGreaterThanOrEqual(g[0]!.events.at(-1)!.createdAt.getTime());
    expect(g[0]!.anchorId).toBe(g[0]!.events[0]!.id);
  });
  it("já houve aviso deste tipo há menos de 30 min: nada sai; passados 30 min: sai UM aviso cobrindo só o que veio depois do anterior", () => {
    const rows = [...[1, 2, 3, 4, 5].map((m) => fail(m)), ...[40, 41, 42, 43, 44].map((m) => fail(m))];
    expect(groups(rows, { login_failures: ago(10) })).toEqual([]);                              // dentro da janela: segura
    const g = groups(rows, { login_failures: ago(35) });
    expect(g).toHaveLength(1);
    expect(g[0]!.count).toBe(5);                                                                   // só as 5 de depois do aviso anterior (35 min atrás)
    expect(groups(rows, { login_failures: ago(30) })).toHaveLength(1);                             // 30 min exatos: libera
  });
  it("o que veio durante a janela entra no aviso da janela seguinte (nada se perde)", () => {
    const during = [8, 9, 10, 11, 12].map((m) => fail(m));                                        // dentro da janela do aviso anterior (feito há 40 min? não: feito há 20)
    expect(groups(during, { login_failures: ago(20) })).toEqual([]);
    const later = groups(during, { login_failures: ago(45) });
    expect(later[0]!.count).toBe(5);
  });
  it("tipos diferentes têm janelas independentes", () => {
    const rows = [...[1, 2, 3, 4, 5].map((m) => fail(m)), row("user.roles.changed", 2, { actorType: "user", actorId: "a", entityId: "b", before: { roles: ["atendimento"] }, after: { roles: ["admin"] } })];
    const g = groups(rows, { login_failures: ago(5) });
    expect(g.map((x) => x.kind)).toEqual(["role_change"]);
  });
  it("sem aviso anterior, só olha as últimas 2 h (não alerta o histórico antigo após um deploy)", () => {
    expect(groups([1, 2, 3, 4, 5].map((m) => fail(m + 130)))).toEqual([]);
  });
});

describe("estornos", () => {
  const refund = (min: number, cents: number) => row("refund.requested", min, { actorType: "user", actorId: "u1", entityType: "order", entityId: `o${min}`, after: { amountCents: cents, refundId: `r${min}` } });
  it("um estorno abaixo do limite (R$ 1.000,00) não alerta; no limite alerta", () => {
    expect(groups([refund(5, 99_999)])).toEqual([]);
    expect(groups([refund(5, 100_000)])[0]).toMatchObject({ kind: "refunds", count: 1 });
  });
  it("limite configurável (valor da chave) vale no lugar do padrão", () => {
    expect(groups([refund(5, 20_000)], {}, 20_000)[0]).toMatchObject({ kind: "refunds" });
    expect(groups([refund(5, 20_000)], {}, 30_000)).toEqual([]);
  });
  it("sequência: 3 estornos pequenos em 60 min alertam; 2 não; fora dos 60 min não contam", () => {
    expect(groups([refund(5, 1000), refund(20, 1000)])).toEqual([]);
    expect(groups([refund(5, 1000), refund(20, 1000), refund(50, 1000)])[0]).toMatchObject({ kind: "refunds", count: 3 });
    expect(groups([refund(5, 1000), refund(20, 1000), refund(70, 1000)])).toEqual([]);
  });
  it("valor ausente ou estranho na auditoria não derruba nem alerta por valor", () => {
    expect(groups([row("refund.requested", 5, { after: null }), row("refund.requested", 6, { after: { amountCents: "abc" } })])).toEqual([]);
  });
});

describe("segundo fator (2FA do painel): qualquer evento alerta", () => {
  it("bloqueio por erros de código, código de recuperação usado, redefinição por administrador e de emergência — um e-mail só por janela de 5 min", () => {
    const rows = ["auth.mfa.locked", "auth.mfa.recovery_used", "auth.mfa.reset", "auth.mfa.reset_breakglass"].map((a, i) => row(a, i + 1, { actorType: "user", actorId: "u1", entityId: "u1", after: { failures: 5 } }));
    const g = groups(rows);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ kind: "mfa", count: 4 });
    expect(groups(rows, { mfa: ago(3) })).toEqual([]);
    expect(groups(rows, { mfa: ago(6) })).toHaveLength(1);
  });
});

describe("outros tipos: qualquer linha alerta", () => {
  it("novo aparelho, papel de usuário, dinheiro e Empresa", () => {
    const rows = [row("auth.login.new_device", 3, { actorType: "user", actorId: "u1", entityId: "u1" }),
      row("user.created", 4, { actorType: "user", actorId: "a1", entityId: "u2", after: { name: "Maria", roles: ["atendimento"] } }),
      row("payment.webhook.amount_mismatch", 5, { entityType: "payment", entityId: "p1", after: { expected: 100, received: 90 } }),
      row("setting.updated", 6, { actorType: "user", actorId: "a1", entityType: "setting", entityId: "store.whatsapp_number", before: { value: "11911112222" }, after: { value: "21933334444" } })];
    expect(groups(rows).map((g) => g.kind).sort()).toEqual(["company_change", "new_device", "payment_anomaly", "role_change"]);
  });
  it("configuração que não é de Empresa não alerta", () => {
    expect(groups([row("setting.updated", 3, { entityType: "setting", entityId: "pricing.min_margin_percent" })])).toEqual([]);
  });
});

describe("de onde sai o pedido de uma ocorrência de dinheiro (M-2 da revisão do #86)", () => {
  const O = "11111111-1111-4111-8111-111111111111"; const P = "22222222-2222-4222-8222-222222222222"; const S = "33333333-3333-4333-8333-333333333333";
  const ref = (action: string, extra: Partial<AuditRow> = {}) => orderRefOf(row(action, 1, extra));
  it("direto: `after.orderId` ou a própria entidade `order`", () => {
    expect(ref("checkout_session.create.unknown", { entityType: "checkout_session", entityId: S, after: { orderId: O } })).toEqual({ orderId: O });
    expect(ref("checkout_session.env_mismatch", { entityType: "checkout_session", entityId: S, after: { orderId: O } })).toEqual({ orderId: O });
    expect(ref("payment.refunded.without_settlement", { entityType: "payment", entityId: P, after: { orderId: O } })).toEqual({ orderId: O });
    expect(ref("payment.refund_effects_held", { entityType: "payment", entityId: P, after: { orderId: O } })).toEqual({ orderId: O });
    expect(ref("payment.exception.opened.paid_without_stock", { entityType: "order", entityId: O })).toEqual({ orderId: O });
    expect(ref("refund.provider_amount_divergence", { entityType: "order", entityId: O })).toEqual({ orderId: O });
  });
  it("por pagamento ou sessão de checkout: o serviço troca o id pelo pedido", () => {
    expect(ref("payment.webhook.amount_mismatch", { entityType: "payment", entityId: P, after: { expected: 1, received: 2 } })).toEqual({ payment: P });
    expect(ref("payment.attach.amount_mismatch", { entityType: "payment", entityId: P })).toEqual({ payment: P });
    expect(ref("checkout_session.failed_but_charged", { entityType: "checkout_session", entityId: S })).toEqual({ session: S });
    expect(ref("checkout_charge.dispute_open", { entityType: "checkout_session", entityId: S, after: { verdict: "linked" } })).toEqual({ session: S });
    expect(ref("checkout_charge.held", { entityType: "checkout_session", entityId: S, after: { verdict: "held_amount" } })).toEqual({ session: S });
  });
  it("sem pedido ligado: cobrança órfã e cobrança retida por conflito (a sessão não é o pedido certo)", () => {
    expect(ref("checkout_charge.orphan", { entityType: "checkout_charge_observation", entityId: S, after: { externalId: "x" } })).toBeNull();
    expect(ref("checkout_charge.held", { entityType: "checkout_session", entityId: S, after: { verdict: "held_conflict" } })).toBeNull();
  });
  it("id que não é UUID, ausente ou lixo nunca vira pedido (nada de texto livre num link)", () => {
    for (const bad of ["../../admin", "1; drop table", "", null, 12345, {}, [O]]) {
      expect(ref("checkout_session.create.unknown", { entityType: "checkout_session", entityId: "x", after: { orderId: bad } }), String(bad)).toBeNull();
      expect(ref("payment.webhook.amount_mismatch", { entityType: "payment", entityId: typeof bad === "string" ? bad : "x" }), String(bad)).toBeNull();
    }
    expect(ref("payment.webhook.amount_mismatch", { entityType: "user", entityId: P })).toBeNull();
    expect(ref("payment.webhook.amount_mismatch", { entityType: "payment", entityId: null, after: "texto" })).toBeNull();
  });
});

describe("o pedido da ENTIDADE vence o `after.orderId` (revisão do #97, baixa 3)", () => {
  const O = "11111111-1111-4111-8111-111111111111"; const OTHER = "99999999-9999-4999-8999-999999999999";
  it("entidade `order` com outro `orderId` no detalhe: vale a entidade (o gravador do futuro não troca o pedido)", () => {
    expect(orderRefOf(row("payment.exception.opened.paid_without_stock", 1, { entityType: "order", entityId: O, after: { orderId: OTHER } }))).toEqual({ orderId: O });
    expect(orderRefOf(row("refund.provider_amount_divergence", 1, { entityType: "order", entityId: O, after: { orderId: OTHER } }))).toEqual({ orderId: O });
  });
  it("sem entidade `order`, o `after.orderId` continua valendo (sessão e pagamento citam o pedido no detalhe)", () => {
    expect(orderRefOf(row("checkout_session.create.unknown", 1, { entityType: "checkout_session", entityId: "11111111-1111-4111-8111-aaaaaaaaaaaa", after: { orderId: OTHER } }))).toEqual({ orderId: OTHER });
  });
});

/**
 * Contrato com os GRAVADORES REAIS (revisão do #97, baixa 6): `orderRefOf` só vale se cada ação de dinheiro for gravada com a entidade e o detalhe que ele espera.
 * Lê o código-fonte de quem grava; se um gravador mudar de forma, este teste avisa antes de o e-mail citar o pedido errado.
 */
describe("contrato com os gravadores da auditoria de dinheiro", () => {
  const src = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
  const call = (file: string, action: string) => { const t = src(file); const i = t.indexOf(action); expect(i, `${action} em ${file}`).toBeGreaterThan(-1); return t.slice(i, i + 700); };
  const cases: [string, string, RegExp][] = [
    ["src/modules/payments/payments.service.ts", '"payment.webhook.amount_mismatch"', /entityType: "payment", entityId: payment\.id/],
    ["src/modules/payments/payments.service.ts", '"payment.attach.amount_mismatch"', /entityType: "payment", entityId: paymentId/],
    ["src/modules/payments/payments.service.ts", '"payment.refunded.without_settlement"', /entityType: "payment"[^\n]*orderId: p\.orderId/],
    ["src/modules/payments/payments.service.ts", '"payment.refund_effects_held"', /entityType: "payment"[^\n]*orderId: p\.orderId/],
    ["src/modules/payments/refunds.service.ts", '"refund.provider_amount_divergence"', /entityType: "order", entityId: r\.order_id/],
    ["src/modules/payments/payment-exceptions.service.ts", "payment.exception.opened.", /entityType: "order", entityId: e\.orderId/],
    ["src/modules/payments/checkout-sessions.service.ts", '"checkout_session.create.unknown"', /entityType: "checkout_session"[^\n]*after: \{ orderId: order\.id/],
    ["src/modules/payments/checkout-sessions.service.ts", '"checkout_session.opened" : "checkout_session.env_mismatch"', /entityType: "checkout_session"[\s\S]*orderId: s\.order_id/],
    ["src/modules/payments/checkout-charges.service.ts", '"checkout_session.failed_but_charged"', /entityType: "checkout_session", entityId: s\.id/],
    ["src/modules/payments/checkout-charges.service.ts", '"checkout_charge.held"', /entityType: "checkout_session", entityId: s\.id/],
    ["src/modules/payments/checkout-charges.service.ts", '"checkout_charge.orphan"', /entityType: "checkout_charge_observation"/],
  ];
  it.each(cases)("%s grava %s como o e-mail espera", (file, action, shape) => { expect(call(file, action)).toMatch(shape); });
});

/**
 * R-23 completo (docs/05-seguranca/ALERTAS_SEGURANCA_EMAIL.md §9), escrito ANTES do código: estorno recusado/desconhecido entra no
 * alerta de dinheiro; 5xx, checkout, webhook, `email.failed`, jobs, backup e o token do Melhor Envio viram o alerta de OPERAÇÃO.
 */
import { describe, expect, it } from "vitest";
import { alertKindOf, selectAlertGroups, type AuditRow } from "../alert-rules";
import { buildAlertEmail } from "../alert-email";
import { buildBrand } from "@/modules/notifications/email-layout";

const NOW = new Date("2026-10-30T15:00:00Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000);
let seq = 0;
const row = (action: string, minAgo: number, extra: Partial<AuditRow> = {}): AuditRow => ({
  id: `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`, action, actorType: "system", actorId: null, entityType: "ops", entityId: null,
  before: null, after: null, ip: null, userAgent: null, createdAt: ago(minAgo), ...extra });
const groups = (rows: AuditRow[], last: Parameters<typeof selectAlertGroups>[1]["lastSentAt"] = {}) => selectAlertGroups(rows, { now: NOW, lastSentAt: last });

describe("de qual alerta é cada sinal novo", () => {
  it("estorno recusado, desconhecido ou recusado na conferência → dinheiro", () => {
    for (const a of ["refund.failed", "refund.unknown", "refund.reconciled.failed"]) expect(alertKindOf(a, null), a).toBe("payment_anomaly");
    for (const a of ["refund.succeeded", "refund.processing", "refund.reconciled.succeeded"]) expect(alertKindOf(a, null), a).toBeNull();
  });
  it("5xx, checkout, webhook, e-mail, job, backup e Melhor Envio → operação", () => {
    for (const a of ["ops.http_5xx", "ops.job_failed", "ops.webhook_rejected", "ops.webhook_error", "ops.shipping_auth_failed",
      "email.failed", "checkout_session.create.failed", "backup.offsite.failed", "backup.retention.failed"]) expect(alertKindOf(a, null), a).toBe("ops_failure");
    for (const a of ["backup.offsite.succeeded", "email.sent.payment_reminder", "checkout_session.create.requested"]) expect(alertKindOf(a, null), a).toBeNull();
  });
});

describe("alerta de operação: quando avisar", () => {
  it("um job com erro já alerta", () => {
    expect(groups([row("ops.job_failed", 2, { after: { key: "poll-payments", count: 1 } })]).map((g) => g.kind)).toEqual(["ops_failure"]);
  });
  it("webhook recusado (assinatura): 1 ou 2 não alertam; 3 na soma das contagens, sim", () => {
    expect(groups([row("ops.webhook_rejected", 2, { after: { count: 1 } })])).toEqual([]);
    expect(groups([row("ops.webhook_rejected", 2, { after: { count: 1 } }), row("ops.webhook_rejected", 9, { after: { count: 1 } })])).toEqual([]);
    expect(groups([row("ops.webhook_rejected", 2, { after: { count: 2 } }), row("ops.webhook_rejected", 9, { after: { count: 1 } })]).map((g) => g.kind)).toEqual(["ops_failure"]);
    // junto com outro sinal de operação, o grupo alerta (o outro sinal basta)
    expect(groups([row("ops.webhook_rejected", 2, { after: { count: 1 } }), row("email.failed", 3, { entityType: "order" })]).map((g) => g.kind)).toEqual(["ops_failure"]);
  });
  it("no máximo um e-mail por hora", () => {
    const r = [row("backup.offsite.failed", 2, { entityType: "backup" })];
    expect(groups(r, { ops_failure: ago(30) })).toEqual([]);
    expect(groups(r, { ops_failure: ago(61) }).map((g) => g.kind)).toEqual(["ops_failure"]);
  });
});

describe("e-mail do alerta de operação", () => {
  const mail = (events: AuditRow[]) => buildAlertEmail({ kind: "ops_failure", events, total: events.length, now: NOW, base: "https://loja.exemplo.com", names: {}, brand: buildBrand({}, "https://loja.exemplo.com") });
  it("resume por motivo, soma as contagens, cita job e rota-padrão e leva ao Status da loja", () => {
    const m = mail([
      row("ops.http_5xx", 1, { after: { key: "/produto/[slug]", status: 500, count: 7 } }),
      row("ops.job_failed", 2, { after: { key: "poll-payments", count: 2 } }),
      row("ops.shipping_auth_failed", 3, { after: { key: "melhorenvio", status: 401, count: 1 } }),
      row("email.failed", 4, { entityType: "order", after: { kind: "order_paid", error: "Error: 422 recipient joao.cliente@exemplo.com invalid" } }),
      row("backup.offsite.failed", 5, { entityType: "backup", after: { reason: "Google recusou a autorização do backup (invalid_grant)" } }),
    ]);
    expect(m.subject).toMatch(/operação/i);
    const text = `${m.text}\n${m.html}`;
    expect(text).toMatch(/7 × erro no servidor/);
    expect(text).toMatch(/2 × tarefa automática com erro/);
    expect(text).toContain("poll-payments");
    expect(text).toContain("/produto/[slug]");
    expect(text).toMatch(/Melhor Envio/);
    expect(text).toMatch(/backup fora do servidor/i);
    expect(text).toMatch(/12 ocorrências/);                       // 7 + 2 + 1 + 1 + 1
    expect(text).toContain("https://loja.exemplo.com/admin/status");
    // nada de mensagem de erro crua (pode ter dado de cliente)
    expect(text).not.toContain("joao.cliente");
    expect(text).not.toContain("invalid_grant");
  });
  // 12/11/2026: o Drive encheu e o backup falhou 4 noites; o e-mail só dizia "backup fora do servidor falhou". Agora diz a causa, em linguagem simples
  it("backup falhou porque o Google Drive das cópias está sem espaço → o e-mail diz isso e o que fazer", () => {
    const m = mail([
      row("backup.offsite.failed", 5, { entityType: "backup", after: { destination: "gdrive", stage: "enviar", cause: "destination_full", reason: "o Google Drive das cópias está sem espaço — libere espaço ou amplie o plano" } }),
      row("backup.offsite.failed", 65, { entityType: "backup", after: { destination: "gdrive", stage: "enviar", cause: "destination_full" } }),
    ]);
    const text = `${m.text}\n${m.html}`;
    expect(text).toMatch(/2 × backup fora do servidor falhou: o Google Drive das cópias está sem espaço — libere espaço ou amplie o plano/);
    expect(text).toMatch(/2 ocorrências/);
  });
  it("a causa só vale na lista fechada: texto livre na auditoria nunca vira texto do e-mail; sem causa, o rótulo de antes", () => {
    const m = mail([
      row("backup.offsite.failed", 5, { entityType: "backup", after: { destination: "gdrive", cause: "<b>texto livre de fora</b>", reason: "Google recusou a autorização do backup (invalid_grant)" } }),
      row("backup.offsite.failed", 9, { entityType: "backup", after: { destination: "s3", cause: "destination_full" } }),
      row("backup.offsite.failed", 12, { entityType: "backup", after: { destination: "<script>", cause: "destination_full" } }),
    ]);
    const text = `${m.text}\n${m.html}`;
    expect(text).not.toContain("texto livre de fora");
    expect(text).not.toContain("<script>");
    expect(text).toMatch(/1 × backup fora do servidor falhou\n/);                          // a causa desconhecida mantém o rótulo antigo, sem sufixo
    expect(text).toMatch(/o armazenamento das cópias \(S3\) está sem espaço/);
    expect(text).toMatch(/o destino das cópias está sem espaço/);                         // destino fora da lista → frase genérica
  });
  it("estorno recusado entra no alerta de dinheiro com rótulo próprio", () => {
    const m = buildAlertEmail({ kind: "payment_anomaly", events: [row("refund.failed", 1, { entityType: "order", entityId: "11111111-1111-4111-8111-111111111111", after: { amountCents: 5000 } })], total: 1, now: NOW, base: "https://loja.exemplo.com", names: {} });
    expect(`${m.text}`).toMatch(/estorno recusado/i);
  });
});

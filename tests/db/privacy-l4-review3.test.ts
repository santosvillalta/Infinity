/**
 * Conferência do delta do #102 (Revisor 2, `cd142b2`, comentário 6365324610) — escrito ANTES das correções (R-08_L4 §12):
 *  - item 2: a recusa da pasta dos arquivos privados era SILENCIOSA e parava a rodada INTEIRA. Agora só as categorias que dependem de arquivo
 *    ficam de fora; o IP do painel, o IP do login e o e-mail na auditoria seguem; a recusa fica registrada e a Prontidão AVISA (BLOQUEIA em
 *    produção com a chave ligada) enquanto a última rodada não alcançou os arquivos;
 *  - item 1 (datas): os testes de corte fiscal conferem a referência fiscal exata (o documento do pedido tem data fixa).
 */
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { customer, setupStore } from "./helpers/stage25";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";

type Out = { status: string; reason?: string; skipped?: string[]; counts: Record<string, { done: number; deferred: number }> };
const run = async (o: Record<string, unknown>) =>
  ((await import("@/modules/privacy/privacy-retention.service")) as unknown as { runRetention: (o: Record<string, unknown>) => Promise<Out> }).runRetention({ dbNow: o.now, ...o });
type Check = { status: string; detail: string };
const runCheck = async (env: Record<string, string>) => {
  const m = (await import("@/modules/ops/readiness")) as unknown as { privacyRetentionRunCheck?: (e: Record<string, string>) => Promise<Check> };
  expect(typeof m.privacyRetentionRunCheck, "privacyRetentionRunCheck existe").toBe("function");
  return m.privacyRetentionRunCheck!(env);
};
const PROD_ON = { NODE_ENV: "production", APP_ENV: "production", PRIVACY_RETENTION: "on" };
const NOW = new Date("2027-09-01T12:00:00Z");
const missing = () => path.join(tmpdir(), `nao-existe-${randomUUID()}`);
const FILE_CATEGORIES = ["guests", "quotes", "conversations", "afterSales", "fiscalOrders"];

let quoteId = ""; let key = ""; let loginId = "";
beforeAll(async () => {
  await truncateAll(); await setupStore();
  process.env.PRIVACY_RETENTION = "on";
  process.env.BACKUP_TARGET = "dir"; process.env.BACKUP_DIR_PATH = tmpdir();
  const q = await db.quote.create({ data: { name: "Foto", email: "pasta-l4@exemplo.com", phone: "1", status: "expired", validUntil: new Date("2026-01-01T12:00:00Z") } });
  await db.$executeRaw`UPDATE quotes SET created_at = '2025-12-01T12:00:00Z', updated_at = '2026-01-01T12:00:00Z' WHERE id = ${q.id}::uuid`;
  key = `quotes/${q.id}/${randomUUID()}.jpg`;
  await getPrivateFileStorage().put(key, Buffer.from("foto"));
  await db.quoteAttachment.create({ data: { quoteId: q.id, kind: "photo", storageKey: key, contentType: "image/jpeg", sizeBytes: 4 } });
  quoteId = q.id;
  await db.auditLog.create({ data: { actorType: "system", action: "auth.login.failed", entityType: "user", ip: "203.0.113.50", createdAt: new Date("2026-06-01T12:00:00Z") } });
  const cu = await customer("login-pasta@exemplo.com");
  loginId = randomUUID();
  await db.customerLoginEvent.create({ data: { id: loginId, customerId: cu, ip: "198.51.100.50", method: "password", createdAt: new Date("2026-06-01T12:00:00Z") } });
});
afterAll(() => { delete process.env.PRIVACY_RETENTION; });

describe("item 2 — pasta inalcançável: só o que depende de arquivo fica de fora, a recusa é registrada e a Prontidão mostra", () => {
  it("sem nenhuma rodada registrada, a Prontidão da rodada está pronta", async () => {
    expect((await runCheck(PROD_ON)).status).toBe("READY");
  });
  it("pasta inexistente: a rodada é PARCIAL — o orçamento com foto fica; o IP do painel e o do login saem", async () => {
    const r = await run({ now: NOW, privateRoot: missing() });
    expect(r.status).toBe("partial");
    expect(r.reason).toMatch(/pasta dos arquivos/);
    expect([...(r.skipped ?? [])].sort()).toEqual([...FILE_CATEGORIES].sort());
    expect((await db.quote.findUniqueOrThrow({ where: { id: quoteId } })).email).toBe("pasta-l4@exemplo.com");
    expect(await getPrivateFileStorage().get(key)).not.toBeNull();
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "auth.login.failed" } })).ip).toBeNull();
    expect(await db.customerLoginEvent.count({ where: { id: loginId } })).toBe(0);
  });
  it("a recusa da pasta fica registrada (auditoria) e a rodada diz o que pulou", async () => {
    const refused = await db.auditLog.findFirst({ where: { action: "privacy.retention.refused" }, orderBy: { createdAt: "desc" } });
    expect((refused?.after as { reason?: string })?.reason).toBe("pasta");
    const ran = await db.auditLog.findFirst({ where: { action: "privacy.retention.run" }, orderBy: { createdAt: "desc" } });
    expect((ran?.after as { pasta?: unknown })?.pasta).toBe(true);
    expect([...((ran?.after as { skipped?: string[] })?.skipped ?? [])].sort()).toEqual([...FILE_CATEGORIES].sort());
  });
  it("Prontidão: BLOQUEADO em produção com a chave ligada; ATENÇÃO fora de produção", async () => {
    const prod = await runCheck(PROD_ON);
    expect(prod.status).toBe("BLOCKED");
    expect(prod.detail).toMatch(/arquivos privados/);
    expect((await runCheck({ NODE_ENV: "test", PRIVACY_RETENTION: "on" })).status).toBe("WARNING");
    const { runReadiness } = await import("@/modules/ops/readiness");
    expect((await runReadiness(PROD_ON)).checks.find((c) => c.id === "PRIVACY_RETENTION_RUN")?.status, "a linha entra na Prontidão").toBe("BLOCKED");
  });
  it("pasta errada (vazia): também parcial — nenhum arquivo conhecido nela", async () => {
    const r = await run({ now: NOW, privateRoot: mkdtempSync(path.join(tmpdir(), "privada-vazia-")) });
    expect(r.status).toBe("partial");
    expect(r.reason).toMatch(/nenhum dos/);
    expect(await getPrivateFileStorage().get(key)).not.toBeNull();
  });
  it("o ensaio com a pasta inalcançável conta tudo, mas registra o problema: a Prontidão avisa ANTES de ligar a chave", async () => {
    const r = await run({ now: NOW, dryRun: true, privateRoot: missing() });
    expect(r.status).toBe("ok");
    expect(r.counts.quotes!.done).toBe(1);
    const ran = await db.auditLog.findFirst({ where: { action: "privacy.retention.run" }, orderBy: { createdAt: "desc" } });
    expect((ran?.after as { pasta?: unknown })?.pasta).toBe(true);
    expect((await runCheck({ NODE_ENV: "production", APP_ENV: "production", PRIVACY_RETENTION: "ensaio" })).status).toBe("WARNING");
  });
  it("com a pasta certa, limpa e a Prontidão volta a ficar pronta", async () => {
    const r = await run({ now: NOW });
    expect(r.status).toBe("ok");
    expect(await getPrivateFileStorage().get(key)).toBeNull();
    expect((await runCheck(PROD_ON)).status).toBe("READY");
  });
  it("outra recusa da rodada inteira (relógio desencontrado) também aparece na Prontidão", async () => {
    const r = await run({ now: NOW, dbNow: new Date(NOW.getTime() + 60 * 60_000) });
    expect(r.status).toBe("refused");
    const c = await runCheck(PROD_ON);
    expect(c.status).toBe("BLOCKED");
    expect(c.detail).toMatch(/relógio/);
    await run({ now: NOW });
    expect((await runCheck(PROD_ON)).status).toBe("READY");
  });
  it("a recusa por chave desligada (comando pedido sem `on`) não conta como problema da rodada", async () => {
    process.env.PRIVACY_RETENTION = "ensaio";
    expect((await run({ now: NOW })).status).toBe("refused");
    process.env.PRIVACY_RETENTION = "on";
    expect((await runCheck(PROD_ON)).status).toBe("READY");
  });
});

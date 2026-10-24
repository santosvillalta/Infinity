/**
 * Ajuste pedido pela coordenação na aprovação do #102 (`0117d5e`, comentário 6371761655) — escrito ANTES do código (R-08_L4 §15):
 *  - a recusa do painel para um pedido da Minha conta NÃO sugere `ops:privacy-anonymize` (com exclusão CANCELADA, isso anonimizaria quem
 *    desistiu): diz o que fazer de verdade;
 *  - o job `privacy-deletions` reconcilia o registro: linha da Minha conta ainda aberta cuja exclusão já foi resolvida (cancelada,
 *    executada, bloqueada) fecha com o desfecho DELA — o que um registro que falhou depois do commit deixou para trás.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { setupStore } from "./helpers/stage25";
import { staffUser } from "./helpers/stage26";
import * as Req from "@/modules/privacy/privacy-requests.service";
import type { SessionUser } from "@/modules/auth/rbac";

let adm: SessionUser;
const job = async () => (await import("@/jobs/privacy-deletions")) as unknown as { run: () => Promise<Record<string, unknown>> };

async function customer(email: string, o: { deleted?: boolean } = {}) {
  return (await db.customer.create({ data: { email, name: "Titular", isGuest: false, emailVerifiedAt: new Date(), deletedAt: o.deleted ? new Date() : null } })).id;
}
/** uma exclusão da Minha conta já resolvida (`status`) cujo pedido no registro ficou "em andamento" (o registro falhou depois do commit) */
async function stuck(email: string, status: "pending" | "cancelled" | "done" | "blocked", o: { deleted?: boolean; reasons?: string[] } = {}) {
  const cid = await customer(email, o);
  const del = await db.accountDeletionRequest.create({ data: { customerId: cid, status, executeAfter: new Date(Date.now() + 86_400_000), cancelTokenHash: randomUUID().replace(/-/g, "").padEnd(64, "0"),
    finishedAt: status === "pending" ? null : new Date(), cancelledVia: status === "cancelled" ? "link" : null, blockReasons: o.reasons ?? [] } });
  const row = await Req.recordPrivacyRequest(db, { kind: "anonymize", channel: "account", email, customerId: cid, status: "in_progress", detail: { exclusao: del.id } });
  return { cid, del, row };
}
const rowOf = (id: string) => db.privacyRequest.findUniqueOrThrow({ where: { id } });

beforeAll(async () => {
  await truncateAll(); await setupStore();
  adm = await staffUser("admin", "adm-juncao3@exemplo.com", "Administração Junção 3");
}, 120_000);
afterAll(async () => { await truncateAll(); });

describe("a recusa do painel diz o que fazer de verdade", () => {
  it("pedido da Minha conta: a mensagem NÃO manda anonimizar pelo comando e fala em conferir a exclusão", async () => {
    const s = await stuck("recusa.texto@exemplo.com", "cancelled");
    const err = await Req.changeRequestStatusFromPanel(adm, { id: s.row.id, status: "cancelled" }).then(() => null, (e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err!.message).not.toMatch(/privacy-anonymize/);
    expect(err!.message).toMatch(/sozinho/);
    expect(err!.message).toMatch(/cancel/i);
  });
});

describe("reconciliador no job privacy-deletions", () => {
  it("fecha cada linha aberta com o desfecho da SUA exclusão; a pendente fica; uma 2ª rodada não muda nada", async () => {
    const canc = await stuck("rec.cancelada@exemplo.com", "cancelled");
    const done = await stuck("rec.executada@exemplo.com", "done", { deleted: true });
    const blocked = await stuck("rec.bloqueada@exemplo.com", "blocked", { reasons: ["pagamento em análise"] });
    const pending = await stuck("rec.pendente@exemplo.com", "pending");
    const r = await (await job()).run();
    expect(r).toMatchObject({ registro: { cancelados: expect.any(Number), atendidos: expect.any(Number), recusados: expect.any(Number) } });
    expect(await rowOf(canc.row.id)).toMatchObject({ status: "cancelled" });
    const d = await rowOf(done.row.id);
    expect(d).toMatchObject({ status: "done" });
    expect(typeof (d.detail as { alreadyAnonymizedAt?: unknown }).alreadyAnonymizedAt).toBe("string");
    const b = await rowOf(blocked.row.id);
    expect(b).toMatchObject({ status: "refused" });
    expect((b.detail as { motivos?: string[] }).motivos).toEqual(["pagamento em análise"]);
    expect(await rowOf(pending.row.id)).toMatchObject({ status: "in_progress" });
    const before = await db.privacyRequest.findMany({ orderBy: { number: "asc" }, select: { id: true, status: true, updatedAt: true } });
    await (await job()).run();
    expect(await db.privacyRequest.findMany({ orderBy: { number: "asc" }, select: { id: true, status: true, updatedAt: true } })).toEqual(before);
  });
  it("exclusão 'concluída' mas a conta NÃO está excluída: não vira 'Atendido' (fica para a equipe ver)", async () => {
    const odd = await stuck("rec.estranha@exemplo.com", "done", { deleted: false });
    await (await job()).run();
    expect(await rowOf(odd.row.id)).toMatchObject({ status: "in_progress" });
  });
  it("linha da Minha conta sem exclusão ligada (registro manual, cópia, correção): o reconciliador não toca", async () => {
    const cid = await customer("rec.sem.ligacao@exemplo.com");
    const row = await Req.recordPrivacyRequest(db, { kind: "anonymize", channel: "account", email: "rec.sem.ligacao@exemplo.com", customerId: cid, status: "in_progress", detail: {} });
    await (await job()).run();
    expect(await rowOf(row.id)).toMatchObject({ status: "in_progress" });
  });
});

/**
 * Infinity AI — Bloco 1: cancelamento e auditoria ATÔMICOS (revisão do PR #19). Banco `_test`. A auditoria real é usada,
 * com um interruptor de teste que a faz FALHAR para a ação escolhida. Prova:
 *  - falha da auditoria ⇒ o cancelamento NÃO fica confirmado (a transição é desfeita junto);
 *  - falha do update (trigger de teste) ⇒ nenhum evento de cancelamento é gravado.
 * No HEAD revisado (4478eae) o primeiro caso falhava: o estado mudava e a falha da auditoria era engolida.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { env } from "@config/env";
import type { SessionUser } from "@/modules/auth/rbac";
import { loadSessionUser } from "@/modules/auth/session-user";

const failOn = vi.hoisted(() => ({ action: null as string | null }));
vi.mock("@/modules/audit/audit.service", async (orig) => {
  const real = await orig<typeof import("@/modules/audit/audit.service")>();
  return { ...real, audit: async (...a: Parameters<typeof real.audit>) => {
    if (failOn.action && a[0].action === failOn.action) throw new Error("falha de auditoria (teste)");
    return real.audit(...a);
  } };
});
const { prepareFromChat, cancelProposal } = await import("@/modules/ai/agent/proposals.service");

let admin: SessionUser;
async function newProposal() {
  const req = await db.aiChatRequest.create({ data: { userId: admin.id, requestKey: randomUUID(), status: "answered", question: "x", permsFingerprint: "x", expiresAt: new Date(Date.now() + 86_400_000) } });
  const r = await prepareFromChat(admin, { tool: "entrada_estoque", args: { sku: "RCV-DH7508", quantidade: 2, motivo: "compra" }, requestKey: randomUUID(), conversationId: null, chatRequestId: req.id,
    question: "Adicione 2 unidades do SKU RCV-DH7508 ao estoque, motivo: compra", now: new Date() });
  expect(r.kind).toBe("proposal");
  return (r as { proposalId: string }).proposalId;
}
beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  (env as { AI_CHAT_ENABLED: boolean }).AI_CHAT_ENABLED = true;
  (env as { AI_PROPOSALS_ENABLED: boolean }).AI_PROPOSALS_ENABLED = true;
  admin = (await loadSessionUser((await db.user.findUniqueOrThrow({ where: { email: env.SEED_ADMIN_EMAIL } })).id))!;
}, 180_000);
afterEach(async () => { failOn.action = null; await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ai_proposals_fail_update ON ai_proposals`); await db.aiProposal.deleteMany(); await db.aiChatRequest.deleteMany(); });
afterAll(async () => { await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ai_proposals_fail_update_fn()`); (env as { AI_CHAT_ENABLED: boolean }).AI_CHAT_ENABLED = false; (env as { AI_PROPOSALS_ENABLED: boolean }).AI_PROPOSALS_ENABLED = false; });

describe("cancelamento e auditoria na MESMA transação", () => {
  it("falha da auditoria ⇒ cancelamento NÃO confirmado (proposta continua aguardando; nenhum evento)", async () => {
    const id = await newProposal();
    failOn.action = "ai.proposal.cancelled";
    await expect(cancelProposal(admin, { proposalId: id })).rejects.toThrow();
    expect((await db.aiProposal.findUniqueOrThrow({ where: { id } })).status).toBe("awaiting_confirmation");
    expect(await db.auditLog.count({ where: { action: "ai.proposal.cancelled", entityId: id } })).toBe(0);
    failOn.action = null;                                                   // auditoria volta: cancelar agora funciona, uma vez
    expect(await cancelProposal(admin, { proposalId: id })).toMatchObject({ status: "cancelled" });
    expect(await db.auditLog.count({ where: { action: "ai.proposal.cancelled", entityId: id } })).toBe(1);
  });

  it("falha do update ⇒ nenhum evento de cancelamento", async () => {
    const id = await newProposal();
    await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION ai_proposals_fail_update_fn() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha de update (teste)'; END $$`);
    await db.$executeRawUnsafe(`CREATE TRIGGER ai_proposals_fail_update BEFORE UPDATE ON ai_proposals FOR EACH ROW EXECUTE FUNCTION ai_proposals_fail_update_fn()`);
    await expect(cancelProposal(admin, { proposalId: id })).rejects.toThrow();
    expect((await db.aiProposal.findUniqueOrThrow({ where: { id } })).status).toBe("awaiting_confirmation");
    expect(await db.auditLog.count({ where: { action: "ai.proposal.cancelled", entityId: id } })).toBe(0);
  });
});

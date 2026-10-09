/**
 * Infinity AI — Bloco 1: rotas HTTP das propostas (banco `_test`). Só a SESSÃO do painel é simulada (Auth.js não roda no
 * Vitest); o resto é real. Prova que as defesas de ../http.ts valem nas rotas novas: origem, formato, tamanho, sessão
 * relida do banco (desativado ⇒ 401), autoria (outro usuário ⇒ 404) e corpo estrito (campos extras ⇒ 400).
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { env } from "@config/env";
import type { SessionUser } from "@/modules/auth/rbac";
import { loadSessionUser } from "@/modules/auth/session-user";
import { setAiProviderForTests } from "@/modules/ai/provider";
import { FixtureAiProvider } from "@/integrations/ai/fixture/fixture-provider";
import { resetBreakerForTests } from "@/modules/ai/circuit-breaker";
import { askAi } from "@/modules/ai/agent/chat.service";

const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@/lib/auth", async () => {
  const { loadSessionUser: load } = await import("@/modules/auth/session-user");
  return { currentUser: async () => (session.userId ? load(session.userId) : null) };
});
const { POST: cancel } = await import("@/app/(admin)/admin/ia/propostas/cancelar/route");
const { POST: reprepare } = await import("@/app/(admin)/admin/ia/propostas/repreparar/route");
const { GET: read } = await import("@/app/(admin)/admin/ia/propostas/[id]/route");

const ORIGIN = "http://localhost:3000";
function req(path: string, body: unknown, o: { origin?: string | null; type?: string; raw?: string } = {}) {
  const text = o.raw ?? JSON.stringify(body);
  const h: Record<string, string> = { host: "localhost:3000", "content-type": o.type ?? "application/json", "content-length": String(Buffer.byteLength(text)) };
  if (o.origin !== null) h.origin = o.origin ?? ORIGIN;
  return new Request(`${ORIGIN}${path}`, { method: "POST", body: text, headers: h });
}
const get = (id: string) => read(new Request(`${ORIGIN}/admin/ia/propostas/${id}`), { params: Promise.resolve({ id }) });
let admin: SessionUser; let proposalId = "";

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin = (await loadSessionUser((await db.user.findUniqueOrThrow({ where: { email: env.SEED_ADMIN_EMAIL } })).id))!;
  (env as { AI_CHAT_ENABLED: boolean }).AI_CHAT_ENABLED = true;
  (env as { AI_PROPOSALS_ENABLED: boolean }).AI_PROPOSALS_ENABLED = true;
  setAiProviderForTests(new FixtureAiProvider()); resetBreakerForTests();
  const r = await askAi(admin, { question: "Adicione 2 unidades do SKU RCV-DH7508 ao estoque, motivo: compra", requestKey: randomUUID() });
  expect(r.status).toBe("proposal");
  proposalId = (r as { proposalId: string }).proposalId;
}, 120_000);
beforeEach(() => { session.userId = admin.id; });
afterAll(async () => { setAiProviderForTests(undefined); (env as { AI_CHAT_ENABLED: boolean }).AI_CHAT_ENABLED = false; (env as { AI_PROPOSALS_ENABLED: boolean }).AI_PROPOSALS_ENABLED = false; await truncateAll(); });

describe("Infinity AI — rotas de propostas", () => {
  it("CSRF/formato/tamanho: sem Origin, outra origem, formulário, texto puro ou corpo grande → recusados sem mudar nada", async () => {
    for (const [path, h] of [["/admin/ia/propostas/cancelar", cancel], ["/admin/ia/propostas/repreparar", reprepare]] as const) {
      const body = { proposalId, requestKey: randomUUID() };
      expect((await h(req(path, body, { origin: null }))).status).toBe(403);
      expect((await h(req(path, body, { origin: "http://site-malicioso.example" }))).status).toBe(403);
      expect((await h(req(path, body, { type: "application/x-www-form-urlencoded", raw: "proposalId=x" }))).status).toBe(415);
      expect((await h(req(path, body, { type: "text/plain" }))).status).toBe(415);
      expect((await h(req(path, {}, { raw: "x".repeat(5000) }))).status).toBe(413);
    }
    expect((await db.aiProposal.findUniqueOrThrow({ where: { id: proposalId } })).status).toBe("awaiting_confirmation");
    expect(await db.aiProposal.count()).toBe(1);
  });

  it("sem sessão → 401; usuário desativado com sessão antiga → 401; outro usuário → 404; campos extras → 400", async () => {
    session.userId = null;
    expect((await cancel(req("/admin/ia/propostas/cancelar", { proposalId }))).status).toBe(401);
    expect((await get(proposalId)).status).toBe(401);
    const off = await db.user.create({ data: { email: "desativado.prop@teste.local", passwordHash: "x", name: "Desativado", isActive: false } });
    session.userId = off.id;
    expect((await cancel(req("/admin/ia/propostas/cancelar", { proposalId }))).status).toBe(401);
    const role = await db.role.findUniqueOrThrow({ where: { code: "admin" } });
    const other = await db.user.create({ data: { email: "outro.admin.prop@teste.local", passwordHash: "x", name: "Outro", roles: { create: [{ roleId: role.id }] } } });
    session.userId = other.id;
    expect((await get(proposalId)).status).toBe(404);
    expect((await cancel(req("/admin/ia/propostas/cancelar", { proposalId }))).status).toBe(404);
    expect((await reprepare(req("/admin/ia/propostas/repreparar", { proposalId, requestKey: randomUUID() }))).status).toBe(404);
    session.userId = admin.id;
    expect((await cancel(req("/admin/ia/propostas/cancelar", { proposalId, userId: other.id }))).status).toBe(400);
    expect((await cancel(req("/admin/ia/propostas/cancelar", { proposalId, status: "succeeded" }))).status).toBe(400);
    expect((await reprepare(req("/admin/ia/propostas/repreparar", { proposalId, requestKey: randomUUID(), params: { quantidade: 999 } }))).status).toBe(400);
    expect((await get("nao-e-uuid")).status).toBe(404);
    expect((await db.aiProposal.findUniqueOrThrow({ where: { id: proposalId } })).status).toBe("awaiting_confirmation");
  });

  it("dono: lê (sem renovar), cancela e prepara de novo; resposta no-store", async () => {
    const before = (await db.aiProposal.findUniqueOrThrow({ where: { id: proposalId } })).expiresAt;
    const g = await get(proposalId);
    expect(g.status).toBe(200); expect(g.headers.get("cache-control")).toContain("no-store");
    expect(((await g.json()) as { proposal: { status: string } }).proposal.status).toBe("awaiting_confirmation");
    expect((await db.aiProposal.findUniqueOrThrow({ where: { id: proposalId } })).expiresAt).toEqual(before);
    const c = await cancel(req("/admin/ia/propostas/cancelar", { proposalId }));
    expect(c.status).toBe(200); expect(((await c.json()) as { proposal: { status: string } }).proposal.status).toBe("cancelled");
    const key = randomUUID();
    const r1 = await (await reprepare(req("/admin/ia/propostas/repreparar", { proposalId, requestKey: key }))).json() as { status: string; proposalId: string; proposal: { status: string } };
    expect(r1.status).toBe("proposal"); expect(r1.proposal.status).toBe("awaiting_confirmation"); expect(r1.proposalId).not.toBe(proposalId);
    const r2 = await (await reprepare(req("/admin/ia/propostas/repreparar", { proposalId, requestKey: key }))).json() as { proposalId: string };
    expect(r2.proposalId).toBe(r1.proposalId);                                         // mesma chave ⇒ mesma proposta
    expect(await db.aiProposal.count()).toBe(2);
  });
});

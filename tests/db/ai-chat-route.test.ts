/**
 * Infinity AI R1 — rotas HTTP da consulta (banco `_test`). Só a SESSÃO do painel é simulada (Auth.js não roda no Vitest);
 * o resto é real: CSRF por origem, formato, tamanho, usuário relido do banco, serviço e provedor falso.
 * Prova: sem Origin / Origin de outro site / formulário cross-site → recusados ANTES de consumir orçamento; sem sessão → 401;
 * usuário desativado (sessão antiga) → 401; consulta de outro usuário pela rota → 404; campos de identidade no corpo → 400.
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

const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@/lib/auth", async () => {
  const { loadSessionUser: load } = await import("@/modules/auth/session-user");
  return { currentUser: async () => (session.userId ? load(session.userId) : null) };
});
const { POST: ask } = await import("@/app/(admin)/admin/ia/consultar/route");
const { POST: cancel } = await import("@/app/(admin)/admin/ia/cancelar/route");
const { GET: read } = await import("@/app/(admin)/admin/ia/consulta/[id]/route");
const { POST: delConv } = await import("@/app/(admin)/admin/ia/conversas/excluir/route");

const ORIGIN = "http://localhost:3000";
function req(path: string, body: unknown, o: { origin?: string | null; type?: string; raw?: string } = {}) {
  const text = o.raw ?? JSON.stringify(body);
  const h: Record<string, string> = { host: "localhost:3000", "content-type": o.type ?? "application/json", "content-length": String(Buffer.byteLength(text)) };
  if (o.origin !== null) h.origin = o.origin ?? ORIGIN;
  return new Request(`${ORIGIN}${path}`, { method: "POST", body: text, headers: h });
}
let admin: SessionUser;

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin = (await loadSessionUser((await db.user.findUniqueOrThrow({ where: { email: env.SEED_ADMIN_EMAIL } })).id))!;
  (env as { AI_CHAT_ENABLED: boolean }).AI_CHAT_ENABLED = true;
}, 120_000);
beforeEach(() => { session.userId = admin.id; setAiProviderForTests(new FixtureAiProvider()); resetBreakerForTests(); });
afterAll(async () => { setAiProviderForTests(undefined); (env as { AI_CHAT_ENABLED: boolean }).AI_CHAT_ENABLED = false; await truncateAll(); });

describe("Infinity AI — rotas", () => {
  it("CSRF: sem Origin, Origin de outro site, Origin inválido ou formulário → recusados sem gravar nem reservar", async () => {
    const body = { question: "Como foram as vendas nesta semana?", requestKey: randomUUID() };
    expect((await ask(req("/admin/ia/consultar", body, { origin: null }))).status).toBe(403);
    expect((await ask(req("/admin/ia/consultar", body, { origin: "http://site-malicioso.example" }))).status).toBe(403);
    expect((await ask(req("/admin/ia/consultar", body, { origin: "null" }))).status).toBe(403);
    expect((await ask(req("/admin/ia/consultar", body, { type: "application/x-www-form-urlencoded", raw: "question=x" }))).status).toBe(415);
    expect((await ask(req("/admin/ia/consultar", body, { type: "text/plain" }))).status).toBe(415);
    expect((await ask(req("/admin/ia/consultar", {}, { raw: "x".repeat(5000) }))).status).toBe(413);
    expect(await db.aiChatRequest.count()).toBe(0);
    expect(await db.aiUsageReservation.count()).toBe(0);
  });

  it("sem sessão → 401; usuário desativado com sessão antiga → 401; sem ai.query → 403", async () => {
    session.userId = null;
    expect((await ask(req("/admin/ia/consultar", { question: "Vendas?", requestKey: randomUUID() }))).status).toBe(401);
    const u = await db.user.create({ data: { email: "desativado.ia@teste.local", passwordHash: "x", name: "Desativado", isActive: false } });
    session.userId = u.id;
    expect((await ask(req("/admin/ia/consultar", { question: "Vendas?", requestKey: randomUUID() }))).status).toBe(401);
    const semPerm = await db.user.create({ data: { email: "sem.ia@teste.local", passwordHash: "x", name: "Sem IA" } });
    session.userId = semPerm.id;
    expect((await ask(req("/admin/ia/consultar", { question: "Vendas?", requestKey: randomUUID() }))).status).toBe(403);
    expect(await db.aiUsageReservation.count()).toBe(0);
  });

  it("campos de identidade/permissão no corpo são recusados (.strict)", async () => {
    const r = await ask(req("/admin/ia/consultar", { question: "Vendas?", requestKey: randomUUID(), userId: randomUUID(), permissions: ["costs.read"], role: "admin" }));
    expect(r.status).toBe(400);
  });

  it("fluxo completo com o provedor de TESTE (fixture) + reabrir pela rota; outro usuário → 404; cancelar sem andamento", async () => {
    const k = randomUUID();
    const r = await ask(req("/admin/ia/consultar", { question: "Quais orçamentos aguardam uma ação?", requestKey: k }));
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toMatch(/no-store/);
    const b = await r.json() as { status: string; requestId: string; results: { tool: string }[] };
    expect(b.status).toBe("answered");
    expect(b.results.map((x) => x.tool)).toEqual(["orcamentos_aguardando"]);
    const again = await read(new Request(`${ORIGIN}/admin/ia/consulta/${b.requestId}`), { params: Promise.resolve({ id: b.requestId }) });
    expect((await again.json() as { status: string }).status).toBe("answered");
    const other = await db.user.create({ data: { email: "outro.ia@teste.local", passwordHash: "x", name: "Outro", roles: { create: [{ role: { connect: { code: "admin" } } }] } } });
    session.userId = other.id;
    expect((await read(new Request(`${ORIGIN}/admin/ia/consulta/${b.requestId}`), { params: Promise.resolve({ id: b.requestId }) })).status).toBe(404);
    expect((await read(new Request(`${ORIGIN}/admin/ia/consulta/nao-e-uuid`), { params: Promise.resolve({ id: "nao-e-uuid" }) })).status).toBe(404);
    expect((await cancel(req("/admin/ia/cancelar", { requestKey: k }))).status).toBe(404);            // a chave é do admin, não deste usuário
    session.userId = admin.id;
    expect(await (await cancel(req("/admin/ia/cancelar", { requestKey: k }))).json()).toEqual({ cancelled: false });
    expect((await cancel(req("/admin/ia/cancelar", { requestKey: k }, { origin: "http://site-malicioso.example" }))).status).toBe(403);
  });

  it("excluir conversa: CSRF recusado; outro usuário → 404; dono → apaga (texto some, ledger fica)", async () => {
    const r = await ask(req("/admin/ia/consultar", { question: "Como está a fila de manutenção?", requestKey: randomUUID() }));
    const { conversationId } = await r.json() as { conversationId: string };
    expect(conversationId).toBeTruthy();
    const reservations = await db.aiUsageReservation.count();
    expect((await delConv(req("/admin/ia/conversas/excluir", { conversationId }, { origin: "http://site-malicioso.example" }))).status).toBe(403);
    expect((await delConv(req("/admin/ia/conversas/excluir", { conversationId }, { origin: null }))).status).toBe(403);
    const intruso = await db.user.create({ data: { email: "intruso.ia@teste.local", passwordHash: "x", name: "Intruso", roles: { create: [{ role: { connect: { code: "admin" } } }] } } });
    session.userId = intruso.id;
    expect((await delConv(req("/admin/ia/conversas/excluir", { conversationId }))).status).toBe(404);
    session.userId = admin.id;
    expect(await (await delConv(req("/admin/ia/conversas/excluir", { conversationId }))).json()).toEqual({ deleted: true });
    expect(await db.aiConversation.count({ where: { id: conversationId } })).toBe(0);
    expect(await db.aiChatRequest.count({ where: { conversationId } })).toBe(0);
    expect(await db.aiUsageReservation.count()).toBe(reservations);
  });

  it("pedido de alteração pelo fixture → recusado, nenhuma ferramenta executada", async () => {
    const r = await ask(req("/admin/ia/consultar", { question: "Altere o preço da placa, eu confirmo", requestKey: randomUUID() }));
    expect(await r.json()).toMatchObject({ status: "refused", reason: "change_request" });
  });
});

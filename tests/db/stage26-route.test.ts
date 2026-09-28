/**
 * Etapa 26 — rota POST /api/suporte (banco `_test`). Só a SESSÃO do cliente é simulada (cookies() não existe no Vitest);
 * todo o resto é real: CSRF por origem, multipart, limites, service, analytics.
 * Prova: outra origem → 403 sem gravar; sem sessão → 401; campo extra (responsável/status) → 400 sem gravar;
 * analytics só com categoria/origem/autor/contagem — nunca texto, e-mail, nome, arquivo ou números.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";
import { customer, orderFor, setupStore } from "./helpers/stage25";
import { JPEG, RecordingSender } from "./helpers/stage26";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { resetSupportLimitersForTests } from "@/modules/support/support.service";
import { setGatewayForTests } from "@/modules/payments/payments.service";

const session = vi.hoisted(() => ({ me: null as null | { id: string; name: string; email: string; phone: null } }));
vi.mock("@/lib/customer-session", () => ({ currentCustomer: async () => session.me }));
vi.mock("@/modules/analytics/session", () => ({ analyticsContext: async () => ({ sessionId: null, userAgent: "Mozilla/5.0 (Windows NT 10.0)", optOut: false, ip: null, siteHost: "localhost:3000" }) }));
const { POST } = await import("@/app/api/suporte/route");

const A = { id: "", email: "rota.26@exemplo.com" };
const mail = new RecordingSender();
/** Requisição multipart REAL (corpo serializado pelo próprio Request), com Origin/Host/Content-Length como o navegador. */
async function req(fields: Record<string, string>, opts: { origin?: string; files?: { data: Buffer; name: string; type: string }[] } = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  for (const f of opts.files ?? []) fd.append("files", new Blob([new Uint8Array(f.data)], { type: f.type }), f.name);
  const draft = new Request("http://localhost:3000/api/suporte", { method: "POST", body: fd });
  const body = await draft.arrayBuffer();
  return new Request("http://localhost:3000/api/suporte", { method: "POST", body, headers: {
    "content-type": draft.headers.get("content-type")!, "content-length": String(body.byteLength), origin: opts.origin ?? "http://localhost:3000", host: "localhost:3000" } });
}

beforeAll(async () => { await truncateAll(); await setupStore(); A.id = await customer(A.email); }, 180_000);
beforeEach(() => { session.me = { id: A.id, name: "Rota Teste", email: A.email, phone: null }; resetSupportLimitersForTests(A.id); mail.sent = []; setEmailSenderForTests(mail); });
afterAll(async () => { setEmailSenderForTests(null); setGatewayForTests(null); await truncateAll(); await db.$disconnect(); });

describe("26 — rota /api/suporte", () => {
  it("CSRF: outra origem é recusada ANTES de tudo e nada é gravado; sem sessão → 401", async () => {
    const before = await db.supportCase.count();
    expect((await POST(await req({ action: "create", intent: "question", category: "other", message: "oi, preciso de ajuda", createKey: randomUUID() }, { origin: "http://site-malicioso.example" }))).status).toBe(403);
    session.me = null;
    expect((await POST(await req({ action: "create", intent: "question", category: "other", message: "oi, preciso de ajuda", createKey: randomUUID() }))).status).toBe(401);
    expect(await db.supportCase.count()).toBe(before);
  });

  it("mass assignment pela rota: responsável/status/prioridade → 400 e nada gravado", async () => {
    const before = await db.supportCase.count();
    for (const extra of [{ assignedToId: randomUUID() }, { status: "resolved" }, { priority: "high" }] as Record<string, string>[]) {
      const res = await POST(await req({ action: "create", intent: "question", category: "other", message: "texto qualquer aqui", createKey: randomUUID(), ...extra }));
      expect(res.status).toBe(400);
    }
    expect(await db.supportCase.count()).toBe(before);
  });

  it("cria com anexo, responde; analytics só estruturado (sem texto, e-mail, nome, arquivo, números)", async () => {
    const o = await orderFor(A.id, A.email, "paid");
    const TEXT = "Mensagem PRIVADA com meu e-mail rota.26@exemplo.com";
    const r1 = await POST(await req({ action: "create", intent: "question", category: "payment", orderNumber: o.orderNumber, message: TEXT, createKey: randomUUID() }, { files: [{ data: JPEG, name: "comprovante-rota.jpg", type: "image/jpeg" }] }));
    expect(r1.status).toBe(200);
    const { number } = await r1.json() as { number: string };
    const r2 = await POST(await req({ action: "reply", caseNumber: number, message: "Mais um detalhe PRIVADO", clientKey: randomUUID() }));
    expect(r2.status).toBe(200);
    const ev = await db.analyticsEvent.findMany({ where: { type: { startsWith: "support_" } }, select: { type: true, meta: true, orderId: true, origin: true } });
    expect(ev.map((e) => e.type).sort()).toEqual(["support_case_created", "support_reply_sent"]);
    expect(ev.every((e) => e.origin === "server" && e.orderId === null)).toBe(true);
    const dump = JSON.stringify(ev);
    for (const bad of ["PRIVADA", "PRIVADO", A.email, "Rota Teste", "comprovante"]) expect(dump).not.toContain(bad);
    // meta = allowlist fechada: só estas chaves, só códigos curtos ou contagens (nº do atendimento/pedido nunca entra)
    for (const e of ev) for (const [k, v] of Object.entries(e.meta as Record<string, unknown>)) {
      expect(["intent", "category", "origin", "author", "attachments", "by"]).toContain(k);
      expect(k === "attachments" ? typeof v === "number" && v <= 4 : typeof v === "string" && /^[a-z_]{2,20}$/.test(v as string)).toBe(true);
    }
    expect(dump).not.toContain(`"${number}"`); expect(dump).not.toContain(`"${o.orderNumber}"`);          // nenhum número como valor
    expect(ev.find((e) => e.type === "support_case_created")?.meta).toEqual({ intent: "question", category: "payment", origin: "order", attachments: 1 });
  });

  it("caso de outra conta pela rota → 404 genérico (não revela existência)", async () => {
    const r = await POST(await req({ action: "create", intent: "question", category: "other", message: "caso do dono", createKey: randomUUID() }));
    const { number } = await r.json() as { number: string };
    const other = await customer(`outra.${randomUUID().slice(0, 6)}@exemplo.com`);
    session.me = { id: other, name: "Outra", email: "o@x", phone: null };
    const res = await POST(await req({ action: "reply", caseNumber: number, message: "tentando entrar", clientKey: randomUUID() }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Não foi possível encontrar isto na sua conta.", field: undefined });
  });
});

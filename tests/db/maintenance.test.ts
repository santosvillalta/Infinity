/** Etapa 24A.4 — manutenção guiada: solicitação, fotos privadas, segurança da rota e analytics (banco *_test). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { readQuoteAttachment, requestMaintenance } from "@/modules/quotes/maintenance.service";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";
import { privateRoot } from "@/integrations/storage/local/local-private-storage";
import { uploadRoot } from "@/integrations/storage/local/local-storage";
import { ingestBrowserEvent, recordServerEvent, resetAnalyticsCacheForTests } from "@/modules/analytics/collect";
import { POST } from "@/app/api/manutencao/route";
import { env } from "@config/env";

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000004", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const semPermissao: SessionUser = { id: "00000000-0000-4000-8000-000000000005", email: "b@x", name: "b", roles: [], permissions: [] };
const contact = { name: "Maria Teste", phone: "(11) 98888-7777", email: "maria@exemplo.com" };
const seg = (m: number, p: Buffer) => { const h = Buffer.alloc(4); h[0] = 0xff; h[1] = m; h.writeUInt16BE(p.length + 2, 2); return Buffer.concat([h, p]); };
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from("JFIF\0\x01\x01", "latin1")), seg(0xe1, Buffer.from("Exif\0\0GPS-23.55,-46.63", "latin1")),
  seg(0xda, Buffer.from([1, 2, 3])), Buffer.from([0x11, 0x22]), Buffer.from([0xff, 0xd9])]);
const keys: string[] = [];

beforeAll(async () => { process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; await truncateAll(); await runSeed(); resetAnalyticsCacheForTests(); });
afterAll(async () => {
  const all = await db.quoteAttachment.findMany({ select: { storageKey: true } });
  await Promise.all([...keys, ...all.map((a) => a.storageKey)].map((k) => getPrivateFileStorage().delete(k)));
  await truncateAll(); await db.$disconnect();
});

describe("24A.4 — solicitação de manutenção (reusa quotes)", () => {
  it("válida: vira orçamento 'maintenance' com sintomas em CÓDIGOS, painel estruturado e item sem preço", async () => {
    const r = await requestMaintenance({ issues: ["image_flickering", "panel_part_dark", "suspect_receiving_card"], details: "Começou depois da chuva.",
      panel: { pitch: "P3.9", environment: "outdoor" }, contact }, [{ bytes: JPEG }]);
    const q = await db.quote.findUniqueOrThrow({ where: { number: BigInt(r.quoteNumber) }, include: { issues: true, maintenance: true, attachments: true, items: true } });
    expect(q.kind).toBe("maintenance"); expect(q.status).toBe("new_"); expect(q.message).toBe("Começou depois da chuva.");
    expect(q.issues.map((i) => [i.issueCode, i.groupCode]).sort()).toEqual([["image_flickering", "unstable"], ["panel_part_dark", "dark"], ["suspect_receiving_card", "component"]]);
    expect(q.maintenance).toMatchObject({ pitch: "P3.9", environment: "outdoor", panelModel: null, brand: null, affectedModules: null });
    expect(q.items).toHaveLength(1); expect(q.items[0]).toMatchObject({ unitPriceCents: null, totalCents: null, quantity: 1 });
    expect(q.totalCents).toBeNull();
    expect(r.groups.sort()).toEqual(["component", "dark", "unstable"]);
    keys.push(...q.attachments.map((a) => a.storageKey));
  });
  it("'não sei identificar' sozinho é válido; dados do painel todos opcionais", async () => {
    const r = await requestMaintenance({ issues: ["unknown"], contact });
    const q = await db.quote.findUniqueOrThrow({ where: { number: BigInt(r.quoteNumber) }, include: { maintenance: true } });
    expect(q.maintenance).toBeNull();
  });
  it("inválidos: sem sintoma, código inexistente, contato ruim", async () => {
    await expect(requestMaintenance({ issues: [], contact })).rejects.toThrow(ZodError);
    await expect(requestMaintenance({ issues: ["placa_receptora_queimada"], contact })).rejects.toThrow(/inválida/);
    await expect(requestMaintenance({ issues: ["unknown"], contact: { ...contact, phone: "123" } })).rejects.toThrow(ZodError);
  });
  it("mass assignment: campo extra (preço, status, origem, kind) é recusado", async () => {
    await expect(requestMaintenance({ issues: ["unknown"], contact, totalCents: 1, status: "accepted" })).rejects.toThrow(ZodError);
    await expect(requestMaintenance({ issues: ["unknown"], contact: { ...contact, customerId: "x" } })).rejects.toThrow(ZodError);
    await expect(requestMaintenance({ issues: ["unknown"], contact, panel: { kind: "products" } })).rejects.toThrow(ZodError);
  });
  it("texto livre: caracteres de controle removidos; HTML fica como TEXTO (exibido escapado)", async () => {
    const r = await requestMaintenance({ issues: ["other_problem"], details: "<script>alert(1)</script>\u0000\u0007 linha\n\n\n\nfim", contact });
    const q = await db.quote.findUniqueOrThrow({ where: { number: BigInt(r.quoteNumber) } });
    expect(q.message).toBe("<script>alert(1)</script> linha\n\nfim");
  });
  it("idempotência: o mesmo envio repetido devolve a mesma solicitação", async () => {
    const key = "00000000-0000-4000-8000-0000000000aa";
    const a = await requestMaintenance({ issues: ["unknown"], contact, idempotencyKey: key });
    const b = await requestMaintenance({ issues: ["unknown"], contact, idempotencyKey: key });
    expect(b).toMatchObject({ quoteNumber: a.quoteNumber, reused: true });
  });
});

describe("24A.4 — fotos: validação, metadados e acesso", () => {
  it("foto válida: tipo pelo conteúdo, EXIF/GPS removido, guardada no armazenamento PRIVADO (fora de /uploads)", async () => {
    const r = await requestMaintenance({ issues: ["module_broken"], contact }, [{ bytes: JPEG }]);
    const a = await db.quoteAttachment.findFirstOrThrow({ where: { quote: { number: BigInt(r.quoteNumber) } } });
    keys.push(a.storageKey);
    expect(a).toMatchObject({ kind: "photo", contentType: "image/jpeg" });
    expect(a.storageKey).toMatch(/^maintenance\/\d{4}-\d{2}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/);   // chave do servidor
    expect(privateRoot().startsWith(uploadRoot())).toBe(false);
    const file = await readQuoteAttachment(admin, a.id);
    expect(file.contentType).toBe("image/jpeg");
    expect(file.data.toString("latin1")).not.toContain("GPS");
  });
  it("arquivo inválido (SVG/HTML renomeado) é recusado e NADA fica gravado", async () => {
    const before = await db.quote.count();
    await expect(requestMaintenance({ issues: ["unknown"], contact }, [{ bytes: JPEG }, { bytes: Buffer.from("<svg onload=alert(1)>") }])).rejects.toThrow(/não é uma imagem válida/);
    expect(await db.quote.count()).toBe(before);
  });
  it("limites: fotos demais e foto grande demais", async () => {
    await expect(requestMaintenance({ issues: ["unknown"], contact }, Array.from({ length: 7 }, () => ({ bytes: JPEG })))).rejects.toThrow(/no máximo 6/);
    await expect(requestMaintenance({ issues: ["unknown"], contact }, [{ bytes: Buffer.concat([JPEG, Buffer.alloc(6 * 1024 * 1024)]) }])).rejects.toThrow(/passa de/);
  });
  it("leitura só com permissão; id inexistente/inválido = não encontrado", async () => {
    const a = await db.quoteAttachment.findFirstOrThrow();
    await expect(readQuoteAttachment(semPermissao, a.id)).rejects.toThrow(/Permissão/);
    await expect(readQuoteAttachment(admin, "00000000-0000-4000-8000-000000000999")).rejects.toThrow(/não encontrad/i);
    await expect(readQuoteAttachment(admin, "../../etc/passwd")).rejects.toThrow(/não encontrad/i);
  });
  it("armazenamento privado recusa chave com caminho (path traversal)", async () => {
    await expect(getPrivateFileStorage().put("../fora.jpg", JPEG)).rejects.toThrow(/inválida/);
    expect(await getPrivateFileStorage().get("../../package.json" as string)).toBeNull();
  });
});

describe("24A.4 — rota pública: CSRF, tamanho, bot e rate limit", () => {
  const url = "http://localhost:3000/api/manutencao";
  async function post(headers: Record<string, string>, fields: Record<string, string> = {}) {
    const fd = new FormData(); for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    const r = new Response(fd); const body = new Uint8Array(await r.arrayBuffer());
    return POST(new Request(url, { method: "POST", body, headers: { "content-type": r.headers.get("content-type")!, "content-length": String(body.length), ...headers } }));
  }
  it("sem Origin ou de outro site → 403", async () => {
    expect((await post({})).status).toBe(403);
    expect((await post({ origin: "https://evil.example" })).status).toBe(403);
  });
  it("corpo declarado grande demais → 413 (antes de ler)", async () => {
    const r = await POST(new Request(url, { method: "POST", body: "x", headers: { origin: "http://localhost:3000", "content-type": "multipart/form-data; boundary=x", "content-length": String(30 * 1024 * 1024) } }));
    expect(r.status).toBe(413);
  });
  it("honeypot preenchido → recusado; depois de 5 tentativas no IP CONFIÁVEL → 429, mesmo trocando o X-Forwarded-For", async () => {
    // revisão do trilho (A2): a chave era o 1º valor do X-Forwarded-For, que o visitante troca a cada envio. Com a política
    // do deploy (proxy que ACRESCENTA o IP real à direita), só a cauda conta.
    const policy = env as { CLIENT_IP_SOURCE: string; TRUSTED_PROXY_HOPS: number };
    const saved = { CLIENT_IP_SOURCE: policy.CLIENT_IP_SOURCE, TRUSTED_PROXY_HOPS: policy.TRUSTED_PROXY_HOPS };
    Object.assign(policy, { CLIENT_IP_SOURCE: "x-forwarded-for", TRUSTED_PROXY_HOPS: 1 });
    try {
      const codes: number[] = [];
      for (let i = 0; i < 6; i++) codes.push((await post({ origin: "http://localhost:3000", "x-forwarded-for": `198.51.100.${i}, 203.0.113.9` }, { website: "http://spam", payload: "{}" })).status);
      expect(codes.slice(0, 5)).toEqual([400, 400, 400, 400, 400]);
      expect(codes[5]).toBe(429);
    } finally { Object.assign(policy, saved); }
  });
});

describe("24A.4 — analytics sem PII", () => {
  const ctx = { sessionId: "00000000-0000-4000-8000-00000000c0de", userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/120", optOut: false, ip: "198.51.100.1", siteHost: "localhost" };
  const ev = (x: Record<string, unknown>) => ({ eventId: crypto.randomUUID(), ...x });
  it("evento de sintoma guarda só códigos conhecidos", async () => {
    expect((await ingestBrowserEvent(ctx, ev({ type: "maintenance_issue_selected", issueCode: "image_flickering", groupCode: "unstable" }))).accepted).toBe(true);
    const row = await db.analyticsEvent.findFirstOrThrow({ where: { type: "maintenance_issue_selected" }, orderBy: { occurredAt: "desc" } });
    expect(row.meta).toEqual({ issue: "image_flickering", group: "unstable" });
  });
  it("PII, texto livre ou código inventado são recusados", async () => {
    expect((await ingestBrowserEvent(ctx, ev({ type: "maintenance_form_started", step: 2, email: "maria@exemplo.com" }))).reason).toBe("invalid");
    expect((await ingestBrowserEvent(ctx, ev({ type: "maintenance_issue_selected", issueCode: "placa_queimada" }))).reason).toBe("invalid");
    expect((await ingestBrowserEvent(ctx, ev({ type: "maintenance_media_added", mediaCount: 2, details: "texto" }))).reason).toBe("invalid");
  });
  it("nenhum evento de manutenção contém dado pessoal", async () => {
    await recordServerEvent({}, { type: "maintenance_request_submitted", meta: { groups: ["dark"], photos: 1 } });
    const rows = await db.analyticsEvent.findMany({ where: { type: { startsWith: "maintenance_" } } });
    const all = JSON.stringify(rows);
    for (const pii of ["Maria", "maria@exemplo.com", "98888", "chuva", "Começou"]) expect(all).not.toContain(pii);
  });
});

/** Envio de foto/vídeo da tela Trabalhos (rota própria: Server Action limita o corpo a 1 MB) — defesas antes de ler o corpo. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { roles } from "@config/roles";
import { portfolioLimits } from "@config/portfolio";
import type { SessionUser } from "@/modules/auth/rbac";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";
import { createCase } from "@/modules/portfolio/portfolio.service";
import { handlePortfolioUpload } from "@/lib/portfolio-upload-route";
import { GPS, jpeg, jpegWithTail, phoneVideo, TAIL_VIDEO } from "../../src/modules/portfolio/__tests__/mp4-fixture";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000000e1", email: "adm@x", name: "Adm", roles: ["admin"], permissions: [...roles.admin] };
const estoque: SessionUser = { ...admin, id: "00000000-0000-4000-8000-0000000000e2", roles: ["estoque"], permissions: [...roles.estoque] };
const HOST = "loja.test";
let caseId = "";

function req(fd: FormData | null, opts: { origin?: string | null; length?: string | null; type?: string } = {}) {
  const body = fd ?? new FormData();
  const r = new Request(`http://${HOST}/api/painel/trabalhos/${caseId}/midia`, { method: "POST", body });
  const h = new Headers(r.headers);
  h.set("host", HOST);
  if (opts.origin !== null) h.set("origin", opts.origin ?? `http://${HOST}`);
  if (opts.type) h.set("content-type", opts.type);
  if (opts.length === null) h.delete("content-length"); else h.set("content-length", opts.length ?? "2048");
  return new Request(r.url, { method: "POST", headers: h, body: r.body, duplex: "half" } as RequestInit);
}
const form = (parts: Record<string, Blob | string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(parts)) if (typeof v === "string") f.append(k, v); else f.append(k, v, k === "poster" ? "capa.jpg" : v.type === "video/mp4" ? "painel.mp4" : "foto.jpg");
  return f;
};
const blob = (b: Buffer, type: string) => new Blob([new Uint8Array(b)], { type });

beforeAll(async () => { await truncateAll(); caseId = (await createCase(admin, { panelType: "Totem", kind: "repair", problem: "Linhas.", solution: "Cabo trocado." })).id; });
afterAll(async () => {
  for (const m of await db.portfolioMedia.findMany()) { await getPrivateFileStorage().delete(m.storageKey); if (m.posterKey) await getPrivateFileStorage().delete(m.posterKey); }
  await truncateAll(); await db.$disconnect();
});

describe("POST /api/painel/trabalhos/[id]/midia", () => {
  it("outra origem (CSRF) → 403, sem ler nada", async () => {
    const r = await handlePortfolioUpload(req(form({ phase: "before", file: blob(jpeg(), "image/jpeg") }), { origin: "https://ataque.example" }), admin, caseId);
    expect(r.status).toBe(403);
    const sem = await handlePortfolioUpload(req(form({ phase: "before", file: blob(jpeg(), "image/jpeg") }), { origin: null }), admin, caseId);
    expect(sem.status).toBe(403);
  });
  it("sem Content-Length ou acima do teto → 413", async () => {
    expect((await handlePortfolioUpload(req(null, { length: null }), admin, caseId)).status).toBe(413);
    expect((await handlePortfolioUpload(req(null, { length: String(portfolioLimits.requestMaxBytes + 1) }), admin, caseId)).status).toBe(413);
  });
  it("papel sem portfolio.write → 403 antes de ler o corpo", async () => {
    const r = await handlePortfolioUpload(req(form({ phase: "before", file: blob(jpeg(), "image/jpeg") })), estoque, caseId);
    expect(r.status).toBe(403);
  });
  it("fase inválida, arquivo ausente ou SVG → 400 com mensagem simples", async () => {
    const a = await handlePortfolioUpload(req(form({ phase: "durante", file: blob(jpeg(), "image/jpeg") })), admin, caseId);
    expect(a.status).toBe(400);
    const b = await handlePortfolioUpload(req(form({ phase: "before" })), admin, caseId);
    expect(b.status).toBe(400);
    const c = await handlePortfolioUpload(req(form({ phase: "before", file: blob(Buffer.from("<svg onload=alert(1)>"), "image/svg+xml") })), admin, caseId);
    expect(c.status).toBe(400);
    expect((await c.json()).error).toMatch(/não aceito/);
  });
  it("limite por pessoa: o envio 61 em 10 min → 429 (antes de ler o corpo)", async () => {
    const quem: SessionUser = { ...admin, id: "00000000-0000-4000-8000-0000000000e9" };
    let last = 0;
    for (let i = 0; i <= portfolioLimits.uploadRate.max; i++) last = (await handlePortfolioUpload(req(form({ phase: "before" })), quem, caseId)).status;
    expect(last).toBe(429);
  });

  it("trabalho inexistente → 404", async () => {
    const r = await handlePortfolioUpload(req(form({ phase: "before", file: blob(jpeg(), "image/jpeg") })), admin, "00000000-0000-4000-8000-000000000000");
    expect(r.status).toBe(404);
  });
  it("foto e vídeo com capa → 200 e a mídia aparece no trabalho", async () => {
    const f = await handlePortfolioUpload(req(form({ phase: "before", file: blob(jpeg(), "image/jpeg") })), admin, caseId);
    expect(f.status).toBe(200);
    const v = await handlePortfolioUpload(req(form({ phase: "after", file: blob(phoneVideo(), "video/mp4"), poster: blob(jpeg(640, 360), "image/jpeg"), alt: "Vídeo do painel." })), admin, caseId);
    expect(v.status).toBe(200);
    expect(await db.portfolioMedia.count({ where: { caseId } })).toBe(2);
    expect(v.headers.get("cache-control")).toContain("no-store");
  });

  it("M-1: foto de celular com 2ª imagem (GPS) e vídeo emendados depois do fim → o arquivo GUARDADO não traz nada disso", async () => {
    const r = await handlePortfolioUpload(req(form({ phase: "before", file: blob(jpegWithTail(), "image/jpeg") })), admin, caseId);
    expect(r.status).toBe(200);
    const { id } = await r.json() as { id: string };
    const row = await db.portfolioMedia.findUniqueOrThrow({ where: { id } });
    const guardado = (await getPrivateFileStorage().get(row.storageKey))!.toString("latin1");
    expect(guardado).not.toContain(GPS);
    expect(guardado).not.toContain(TAIL_VIDEO);
    expect(guardado.endsWith("\xff\xd9")).toBe(true);
  });
});

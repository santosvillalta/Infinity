/**
 * Arquiteto 13 — bug 1 (docs/03-funcionalidades/ARQ13_FOTO_GRANDE_E_VITRINE.md), escrito ANTES da correção.
 * Foto de produto de 1–5 MB derrubava a página ("Application error … Digest"): ia por Server Action, que o Next corta em 1 MB.
 * Agora: rota própria `POST /api/painel/produtos/[id]/fotos`, uma foto por envio, defesas antes de ler o corpo, mensagem simples
 * em todo recusado. Substituídos: o banco (só "o produto existe"), o service de produtos (só registra) e o armazenamento (memória).
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionUser } from "@/modules/auth/rbac";

const h = vi.hoisted(() => ({
  puts: [] as { key: string; body: Buffer; contentType: string }[],
  added: [] as { productId: string; url: string; alt: string | null | undefined }[],
}));
const PID = "00000000-0000-4000-8000-0000000013b1";
const OUTRO = "00000000-0000-4000-8000-0000000013b9";   // UUID válido de produto que não existe
const HOST = "loja.test";
const user = (permissions = ["products.write"], id = "00000000-0000-4000-8000-0000000013b2") => ({ id, email: "a@x", name: "a", roles: ["x"], permissions }) as unknown as SessionUser;

vi.mock("@/lib/db", async () => ({
  db: { product: { findFirst: async ({ where }: { where: { id: string } }) => (where.id === PID ? { id: PID } : null) } },
  Prisma: (await import("@/generated/prisma/client")).Prisma,
}));
vi.mock("@/modules/products/products.service", () => ({
  addImage: async (_u: unknown, productId: string, img: { url: string; alt?: string | null }) => { h.added.push({ productId, url: img.url, alt: img.alt }); return { id: "img" }; },
}));
vi.mock("@/modules/storage/storage.service", async (orig) => ({
  ...(await orig<typeof import("@/modules/storage/storage.service")>()),
  getFileStorage: () => ({ id: "local", put: async (key: string, body: Buffer, contentType: string) => { h.puts.push({ key, body, contentType }); return { url: `/uploads/${key}`, key }; }, delete: async () => undefined }),
}));

const { handleProductImageUpload, PRODUCT_IMAGE_RATE, ALT_MAX } = await import("@/lib/product-image-upload-route");
const { MAX_IMAGE_BYTES, MAX_IMAGE_REQUEST_BYTES } = await import("@/modules/storage/storage.service");

const seg = (m: number, p: Buffer) => { const b = Buffer.alloc(4); b[0] = 0xff; b[1] = m; b.writeUInt16BE(p.length + 2, 2); return Buffer.concat([b, p]); };
const sof = (w: number, hh: number) => { const p = Buffer.alloc(15); p[0] = 8; p.writeUInt16BE(hh, 1); p.writeUInt16BE(w, 3); p[5] = 3; return seg(0xc0, p); };
/** JPEG de teste com `scan` bytes de imagem (o tamanho de uma foto de celular comum). */
const jpeg = (scan = 3) => Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from("JFIF\0\x01\x01", "latin1")), sof(4000, 3000),
  seg(0xda, Buffer.from([1, 2, 3])), Buffer.alloc(scan, 0x11), Buffer.from([0xff, 0xd9])]);

function req(files: { body: Buffer; name: string; type?: string }[], opts: { origin?: string | null; length?: string | null; alt?: string; pid?: string } = {}) {
  const fd = new FormData();
  for (const f of files) fd.append("file", new File([new Uint8Array(f.body)], f.name, { type: f.type ?? "image/jpeg" }));
  if (opts.alt) fd.set("alt", opts.alt);
  const r = new Request(`http://${HOST}/api/painel/produtos/${opts.pid ?? PID}/fotos`, { method: "POST", body: fd });
  const hd = new Headers(r.headers);
  hd.set("host", HOST);
  if (opts.origin !== null) hd.set("origin", opts.origin ?? `http://${HOST}`);
  const size = files.reduce((s, f) => s + f.body.length, 0) + 1024;
  if (opts.length === null) hd.delete("content-length"); else hd.set("content-length", opts.length ?? String(size));
  return new Request(r.url, { method: "POST", headers: hd, body: r.body, duplex: "half" } as RequestInit);
}
const enviar = async (files: Parameters<typeof req>[0], opts: Parameters<typeof req>[1] = {}, u = user()) => {
  const r = await handleProductImageUpload(req(files, opts), u, opts.pid ?? PID);
  return { status: r.status, body: (await r.json()) as { ok?: boolean; error?: string } };
};

beforeEach(() => { h.puts.length = 0; h.added.length = 0; });

describe("Arq13 — foto de produto de até 5 MB é aceita (antes: tela de erro do Next)", () => {
  it("foto de ~4,5 MB → 200, gravada e registrada com a descrição", async () => {
    const r = await enviar([{ body: jpeg(Math.floor(4.5 * 1024 * 1024)), name: "painel.jpg" }], { alt: "Painel visto de frente" });
    expect(r).toEqual({ status: 200, body: { ok: true } });
    expect(h.puts).toHaveLength(1);
    expect(h.puts[0].key).toMatch(new RegExp(`^products/${PID}/[0-9a-f-]{36}\\.jpg$`));
    expect(h.added).toEqual([{ productId: PID, url: `/uploads/${h.puts[0].key}`, alt: "Painel visto de frente" }]);
  });
  it("acima de 5 MB → 413 com mensagem simples (pelo tamanho declarado e pelo real), nada gravado", async () => {
    const grande = jpeg(MAX_IMAGE_BYTES);
    const a = await enviar([{ body: grande, name: "grande.jpg" }]);                                   // declarado acima do teto do envio
    expect(a.status).toBe(413); expect(a.body.error).toContain("mais de 5 MB");
    const b = await enviar([{ body: grande, name: "grande.jpg" }], { length: "4096" });               // declarado mentindo
    expect(b.status).toBe(413); expect(b.body.error).toContain("mais de 5 MB");
    expect(h.puts).toHaveLength(0);
  });
});

describe("Arq13 — defesas antes de ler o corpo", () => {
  const foto = () => [{ body: jpeg(), name: "f.jpg" }];
  it("outra origem ou sem origem (CSRF) → 403", async () => {
    expect((await enviar(foto(), { origin: "https://ataque.example" })).status).toBe(403);
    expect((await enviar(foto(), { origin: null })).status).toBe(403);
    expect((await enviar(foto(), { origin: "null" })).status).toBe(403);                // Origin "null" (iframe/arquivo local): 403, sem exceção
    expect(h.puts).toHaveLength(0);
  });
  it("sem Content-Length → 413", async () => {
    expect((await enviar(foto(), { length: null })).status).toBe(413);
  });
  it("papel sem products.write → 403, nada gravado", async () => {
    const r = await enviar(foto(), {}, user(["orders.read"]));
    expect(r.status).toBe(403); expect(h.puts).toHaveLength(0);
  });
  it("id que não é de produto (caminho forjado) ou produto inexistente → 404, nada gravado", async () => {
    expect((await enviar(foto(), { pid: "../../outra-pasta" })).status).toBe(404);
    expect((await enviar(foto(), { pid: OUTRO })).status).toBe(404);
    expect(h.puts).toHaveLength(0);
  });
  it("nenhuma ou duas fotos no mesmo envio → 400 (uma por envio)", async () => {
    expect((await enviar([])).status).toBe(400);
    expect((await enviar([...foto(), ...foto()])).status).toBe(400);
    expect(h.puts).toHaveLength(0);
  });
  it("arquivo que não é imagem → 400 com o motivo, nada gravado", async () => {
    const r = await enviar([{ body: Buffer.from("<html><script>alert(1)</script></html>"), name: "foto.jpg" }]);
    expect(r.status).toBe(400); expect(r.body.error).toContain("foto.jpg");
    expect(h.puts).toHaveLength(0);
  });
  it("descrição da foto acima do teto → 400, nada gravado (B-1 da revisão do #159)", async () => {
    const r = await enviar(foto(), { alt: "x".repeat(ALT_MAX + 1) });
    expect(r.status).toBe(400); expect(r.body.error).toContain(`${ALT_MAX} caracteres`);
    expect(h.puts).toHaveLength(0);
    expect((await enviar(foto(), { alt: "x".repeat(ALT_MAX) })).status).toBe(200);
  });
  it("muitos envios seguidos da mesma pessoa → 429", async () => {
    const quem = user(["products.write"], "00000000-0000-4000-8000-0000000013b3");
    let last = 0;
    for (let i = 0; i <= PRODUCT_IMAGE_RATE.max; i++) last = (await enviar([], {}, quem)).status;
    expect(last).toBe(429);
  });
});

describe("Arq13 — limites coerentes nas camadas", () => {
  it("foto (5 MB) < corpo do envio < middleware do painel (10 MB) < nginx (05-proxy.sh)", () => {
    expect(MAX_IMAGE_BYTES).toBe(5 * 1024 * 1024);
    expect(MAX_IMAGE_REQUEST_BYTES).toBeGreaterThan(MAX_IMAGE_BYTES);
    expect(MAX_IMAGE_REQUEST_BYTES).toBeLessThan(10 * 1024 * 1024);
    const nginx = readFileSync("scripts/deploy/05-proxy.sh", "utf8").match(/^client_max_body_size (\d+)m;/m);
    expect(nginx).not.toBeNull();
    expect(Number(nginx![1]) * 1024 * 1024).toBeGreaterThan(MAX_IMAGE_REQUEST_BYTES);
  });
  it("a foto de produto não passa mais por Server Action (teto de 1 MB do Next)", () => {
    expect(readFileSync("src/app/(admin)/admin/produtos/actions.ts", "utf8")).not.toContain("uploadImageAction");
    expect(readFileSync("src/components/admin/image-dropzone.tsx", "utf8")).not.toMatch(/<form[^>]*action=/);
  });
});

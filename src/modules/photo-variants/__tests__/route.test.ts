import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** A rota pública de verdade (cabeçalhos, status), com uma pasta de uploads temporária no lugar do volume. */
let root: string;
vi.mock("@/integrations/storage/local/local-storage", () => ({ uploadRoot: () => root }));

const call = async (w: string, parts: string[], v = "v1") => {
  const { GET } = await import("@/app/fotos/[v]/[w]/[...path]/route");
  return GET(new Request(`http://localhost/fotos/${v}/${w}/${parts.join("/")}`), { params: Promise.resolve({ v, w, path: parts }) });
};

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "fotos-rota-"));
  await mkdir(path.join(root, "products", "p1"), { recursive: true });
  await writeFile(path.join(root, "products", "p1", "a.png"), await sharp({ create: { width: 900, height: 600, channels: 3, background: "#336699" } }).png().toBuffer());
  await writeFile(path.join(root, "products", "p1", "ruim.png"), "não é imagem");
});
afterAll(async () => { await rm(root, { recursive: true, force: true }); });

describe("GET /fotos/<largura>/<caminho>", () => {
  it("devolve WebP leve com cache de 1 ano (immutable) e nosniff", async () => {
    const r = await call("480", ["products", "p1", "a.png"]);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/webp");
    expect(r.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(Number(r.headers.get("content-length"))).toBeGreaterThan(0);
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    const body = Buffer.from(await r.arrayBuffer());
    expect((await sharp(body).metadata()).width).toBe(480);
  });
  it("imagem de compartilhamento (/fotos/v1/og/…): JPEG 1200×630 ≤ 300 KB, cache longo, sem cookie e com nosniff — o que o WhatsApp precisa", async () => {
    const r = await call("og", ["products", "p1", "a.png"]);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/jpeg");
    expect(r.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("set-cookie")).toBeNull();
    const body = Buffer.from(await r.arrayBuffer());
    expect(body.length).toBeLessThanOrEqual(300 * 1000);
    expect(r.headers.get("content-length")).toBe(String(body.length));   // r249 M1: o tamanho vai no cabeçalho
    const m = await sharp(body).metadata();
    expect([m.format, m.width, m.height]).toEqual(["jpeg", 1200, 630]);
  });
  it("HEAD (o curl -sI do roteiro e robôs que olham o tamanho antes de baixar): mesmos cabeçalhos, Content-Length ≤ 300 KB, sem corpo", async () => {
    const { HEAD } = await import("@/app/fotos/[v]/[w]/[...path]/route");
    const parts = ["products", "p1", "a.png"];
    const r = await HEAD(new Request("http://localhost/fotos/v1/og/products/p1/a.png", { method: "HEAD" }), { params: Promise.resolve({ v: "v1", w: "og", path: parts }) });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/jpeg");
    expect(r.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    const len = Number(r.headers.get("content-length"));
    expect(len).toBeGreaterThan(0); expect(len).toBeLessThanOrEqual(300 * 1000);
    expect((await r.arrayBuffer()).byteLength).toBe(0);
    const bad = await HEAD(new Request("http://localhost/x", { method: "HEAD" }), { params: Promise.resolve({ v: "v1", w: "og", path: ["products", "..", "a.png"] }) });
    expect(bad.status).toBe(404);
  });
  it("og com versão errada ou variação do nome → 404 sem cache", async () => {
    for (const [w, v] of [["og", "v2"], ["og", "v0"], ["OG", "v1"], ["og ", "v1"], ["og.jpg", "v1"]]) {
      const r = await call(w, ["products", "p1", "a.png"], v);
      expect(r.status, `${v}/${w}`).toBe(404);
      expect(r.headers.get("cache-control")).toBe("no-store");
    }
  });
  it("og de foto estragada → original com cache curto (não fica preso 1 ano)", async () => {
    const r = await call("og", ["products", "p1", "ruim.png"]);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(r.headers.get("cache-control")).toBe("public, max-age=60");
  });
  it("fallback (conversão impossível) devolve o ORIGINAL com cache curto — não fica preso 1 ano sob a URL da variante", async () => {
    const r = await call("480", ["products", "p1", "ruim.png"]);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(r.headers.get("cache-control")).toBe("public, max-age=60");
    expect(await r.text()).toBe("não é imagem");
  });
  it("versão diferente da atual → 404 sem cache (URL antiga/futura nunca serve variante)", async () => {
    for (const v of ["v0", "v2", "", "latest", "1"]) {
      const r = await call("480", ["products", "p1", "a.png"], v);
      expect(r.status, v).toBe(404);
      expect(r.headers.get("cache-control")).toBe("no-store");
    }
  });
  it("largura fora da lista → 404 sem cache", async () => {
    for (const w of ["100", "481", "5000", "0", "abc", "480.5", "%34%38%30"]) {
      const r = await call(w, ["products", "p1", "a.png"]);
      expect(r.status, w).toBe(404);
      expect(r.headers.get("cache-control")).toBe("no-store");
    }
  });
  it("travessia, absoluto, extensão falsa, variante de variante e arquivo inexistente → 404", async () => {
    for (const parts of [["products", "..", "..", "x.png"], ["..", "..", "etc", "passwd"], ["products", "%2e%2e", "a.png"], ["products", "p1", "a\\..\\a.png"], ["/etc/passwd"],
      ["products", "p1", "a.svg"], ["_variantes", "480", "products", "p1", "a.png.webp"], ["products", "p1", "a.png.webp"], ["products", "p1", "nao-existe.png"], []]) {
      expect((await call("480", parts)).status, parts.join("|")).toBe(404);
    }
  });
});

describe("interruptor PHOTO_VARIANTS desligado", () => {
  it("a rota devolve o ORIGINAL (cache curto), sem converter nem criar a pasta de variantes", async () => {
    vi.resetModules();
    vi.doMock("@config/photo-variants", async (orig) => { const m = await orig<typeof import("@config/photo-variants")>(); return { ...m, photoVariants: { ...m.photoVariants, enabled: false } }; });
    vi.doMock("@/integrations/storage/local/local-storage", () => ({ uploadRoot: () => root }));
    const { GET } = await import("@/app/fotos/[v]/[w]/[...path]/route");
    const parts = ["products", "p1", "a.png"];
    const r = await GET(new Request("http://localhost/x"), { params: Promise.resolve({ v: "v1", w: "320", path: parts }) });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(r.headers.get("cache-control")).toBe("public, max-age=60");
    const og = await GET(new Request("http://localhost/x"), { params: Promise.resolve({ v: "v1", w: "og", path: parts }) });
    expect(og.status).toBe(200);
    expect(og.headers.get("content-type")).toBe("image/png");
    expect(og.headers.get("cache-control")).toBe("public, max-age=60");
    const bad = await GET(new Request("http://localhost/x"), { params: Promise.resolve({ v: "v1", w: "320", path: ["products", "..", "a.png"] }) });
    expect(bad.status).toBe(404);
    vi.doUnmock("@config/photo-variants");
  });
});

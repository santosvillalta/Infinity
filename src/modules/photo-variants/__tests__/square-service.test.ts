import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { photoVariants } from "@config/photo-variants";
import { parseVariant } from "../paths";
import { createVariantService } from "../service";

/**
 * A rota pública com o tamanho novo `sq` (foto quadrada para o Google; docs/03-funcionalidades/FOTO_QUADRADA_NO_GOOGLE.md): disco e sharp de verdade
 * numa pasta temporária. O que se prova: mesmas travas das outras variantes (caminho, fila, tempo, cache, recuo para a original) e que a prévia `og` não mudou.
 */
let root: string;
vi.mock("@/integrations/storage/local/local-storage", () => ({ uploadRoot: () => root }));
const P = (name: string) => ["products", "p1", name];
const SLOW = 30_000;
const SIZE = photoVariants.square.size;

async function produtoNoBranco(w: number, h: number, pw: number, ph: number) {
  return sharp({ create: { width: w, height: h, channels: 3, background: "#ffffff" } })
    .composite([{ input: await sharp({ create: { width: pw, height: ph, channels: 3, background: "#cc1e3c" } }).png().toBuffer(), left: Math.floor((w - pw) / 2), top: Math.floor((h - ph) / 2) }]).png().toBuffer();
}
const cacheFile = (name: string) => path.join(root, photoVariants.cacheDir, photoVariants.version, photoVariants.square.token, "products", "p1", `${name}.jpg`);
const exists = (f: string) => stat(f).then(() => true, () => false);

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "fotos-sq-"));
  await mkdir(path.join(root, "products", "p1"), { recursive: true });
  const w = (n: string, b: Buffer | string) => writeFile(path.join(root, "products", "p1", n), b);
  await w("larga.png", await produtoNoBranco(1600, 900, 1000, 400));
  await w("escura.png", await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#101418" } }).png().toBuffer());
  await w("estragada.png", "não é imagem");
  await w("troca.png", await produtoNoBranco(1600, 900, 1000, 400));
});
afterAll(async () => { await rm(root, { recursive: true, force: true }); });

describe("parseVariant: o token sq é texto exato", () => {
  it("'sq' e 'og' valem; variações não", () => {
    expect(parseVariant("sq")).toBe("sq");
    expect(parseVariant("og")).toBe("og");
    for (const raw of ["SQ", "sq ", " sq", "sq.jpg", "sqq", "s", "0sq", "1200", "%73q", "sq\n"]) expect(parseVariant(raw) === "sq", JSON.stringify(raw)).toBe(false);
    expect(parseVariant("sq\n")).toBeNull();
  });
});

describe("serve(…, 'sq'): JPEG quadrado 1200×1200", { timeout: SLOW }, () => {
  it("foto larga vira JPEG 1200×1200 de até 500 KB e fica guardada em _variantes/<v>/sq; a 2ª visita lê do disco", async () => {
    const svc = createVariantService({ root, timeoutMs: SLOW });
    const r = await svc.serve(P("larga.png"), "sq");
    expect(r.kind).toBe("variant");
    if (r.kind !== "variant") return;
    expect(r.contentType).toBe("image/jpeg");
    expect(r.data.length).toBeLessThanOrEqual(photoVariants.square.maxBytes);
    const m = await sharp(r.data).metadata();
    expect([m.format, m.width, m.height]).toEqual(["jpeg", SIZE, SIZE]);
    expect(await exists(cacheFile("larga.png"))).toBe(true);
    const de = await svc.serve(P("larga.png"), "sq");
    expect(de.kind === "variant" && Buffer.compare(de.data, r.data) === 0).toBe(true);
  });

  it("a prévia do WhatsApp (og) e as larguras continuam como eram: outro tamanho, outro arquivo de cache", async () => {
    const svc = createVariantService({ root, timeoutMs: SLOW });
    const og = await svc.serve(P("larga.png"), "og");
    expect(og.kind === "variant" && og.contentType === "image/jpeg").toBe(true);
    if (og.kind === "variant") { const m = await sharp(og.data).metadata(); expect([m.width, m.height]).toEqual([1200, 630]); }
    const w480 = await svc.serve(P("larga.png"), 480);
    expect(w480.kind === "variant" && w480.contentType === "image/webp").toBe(true);
  });

  it("foto escura: responde a ORIGINAL (mesmos bytes), sem gravar nada no cache", async () => {
    const svc = createVariantService({ root, timeoutMs: SLOW });
    const r = await svc.serve(P("escura.png"), "sq");
    expect(r.kind).toBe("original");
    if (r.kind === "original") { expect(r.contentType).toBe("image/png"); expect(Buffer.compare(r.data, await readFile(path.join(root, "products", "p1", "escura.png")))).toBe(0); }
    expect(await exists(cacheFile("escura.png"))).toBe(false);
  });

  it("foto que não vira quadrada NÃO é analisada de novo a cada visita (a decisão fica na memória)", async () => {
    const convertSquare = vi.fn(async () => null);
    const svc = createVariantService({ root, timeoutMs: SLOW, convertSquare });
    for (let i = 0; i < 4; i++) expect((await svc.serve(P("escura.png"), "sq")).kind).toBe("original");
    expect(convertSquare).toHaveBeenCalledTimes(1);
  });

  it("foto estragada → original (nunca imagem quebrada) e erro de conversão NÃO vira decisão guardada (tenta de novo depois)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const svc = createVariantService({ root, timeoutMs: SLOW });
    expect((await svc.serve(P("estragada.png"), "sq")).kind).toBe("original");
    expect((await svc.serve(P("estragada.png"), "sq")).kind).toBe("original");
    expect(spy.mock.calls.filter((c) => String(c[0]).includes("conversão falhou")).length).toBe(2);
    spy.mockRestore();
  });

  it("conversão lenta: passado o teto responde a original (nunca espera para sempre)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const lenta = vi.fn(() => new Promise<Buffer | null>((res) => setTimeout(() => res(Buffer.from("tarde")), 400)));
    const svc = createVariantService({ root, timeoutMs: 60, convertSquare: lenta });
    const t0 = Date.now();
    const r = await svc.serve(P("troca.png"), "sq");
    expect(r.kind).toBe("original");
    expect(Date.now() - t0).toBeLessThan(300);
    await new Promise((res) => setTimeout(res, 450));   // a conversão atrasada termina sozinha, sem erro solto
    spy.mockRestore();
  });

  it("5 pedidos iguais ao mesmo tempo dividem UMA conversão (clique duplo, robô em paralelo)", async () => {
    await rm(path.join(root, photoVariants.cacheDir), { recursive: true, force: true });
    const conv = vi.fn(async (b: Buffer) => { await new Promise((r) => setTimeout(r, 50)); const { squareFrom } = await import("../square"); const s = await squareFrom(b, sharp); return s.kind === "square" ? s.data : null; });
    const svc = createVariantService({ root, timeoutMs: SLOW, convertSquare: conv });
    const rs = await Promise.all(Array.from({ length: 5 }, () => svc.serve(P("larga.png"), "sq")));
    expect(rs.every((r) => r.kind === "variant")).toBe(true);
    expect(conv).toHaveBeenCalledTimes(1);
    expect(svc.pending).toBe(0);
  });

  it("uma conversão por vez: pedidos de fotos diferentes entram na fila (nunca 2 decodificações juntas)", async () => {
    await rm(path.join(root, photoVariants.cacheDir), { recursive: true, force: true });
    let ativas = 0, pico = 0;
    const conv = async (b: Buffer) => { ativas++; pico = Math.max(pico, ativas); await new Promise((r) => setTimeout(r, 30)); ativas--; const { squareFrom } = await import("../square"); const s = await squareFrom(b, sharp); return s.kind === "square" ? s.data : null; };
    const svc = createVariantService({ root, timeoutMs: SLOW, convertSquare: conv });
    await Promise.all(["larga.png", "troca.png", "larga.png"].map((n) => svc.serve(P(n), "sq")));
    expect(pico).toBe(1);
  });

  it("original trocado depois (arquivo mais novo que o cache): refaz a quadrada", async () => {
    const svc = createVariantService({ root, timeoutMs: SLOW });
    const a = await svc.serve(P("troca.png"), "sq");
    expect(a.kind).toBe("variant");
    await writeFile(path.join(root, "products", "p1", "troca.png"), await produtoNoBranco(1200, 1200, 400, 1100));
    const futuro = new Date(Date.now() + 5_000); await utimes(path.join(root, "products", "p1", "troca.png"), futuro, futuro);
    const b = await svc.serve(P("troca.png"), "sq");
    expect(b.kind === "variant" && a.kind === "variant" && Buffer.compare(a.data, b.data) !== 0).toBe(true);
  });

  it("a quadrada acima do teto de 500 KB → original, sem gravar", async () => {
    const svc = createVariantService({ root, timeoutMs: SLOW, convertSquare: async () => Buffer.alloc(photoVariants.square.maxBytes + 1, 1) });
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await rm(path.join(root, photoVariants.cacheDir), { recursive: true, force: true });
    const r = await svc.serve(P("larga.png"), "sq");
    spy.mockRestore();
    expect(r.kind).toBe("original");
    expect(await exists(cacheFile("larga.png"))).toBe(false);
  });

  it("o mesmo caminho validado: travessia, SVG, pasta de variantes e variante de variante → 404", async () => {
    const svc = createVariantService({ root, timeoutMs: SLOW });
    for (const parts of [["products", "..", "p1", "larga.png"], ["products", "p1", "a.svg"], ["_variantes", "v1", "sq", "products", "p1", "larga.png.jpg"], ["products", "p1", "larga.png.jpg"], ["products", "p1"], ["products", "p1", "x", "larga.png"]]) {
      expect((await svc.serve(parts, "sq")).kind, parts.join("|")).toBe("notfound");
    }
  });
});

describe("GET /fotos/v1/sq/… (a rota de verdade)", { timeout: SLOW }, () => {
  const call = async (w: string, parts: string[], v = "v1") => {
    const { GET } = await import("@/app/fotos/[v]/[w]/[...path]/route");
    return GET(new Request(`http://localhost/fotos/${v}/${w}/${parts.join("/")}`), { params: Promise.resolve({ v, w, path: parts }) });
  };
  it("JPEG 1200×1200 com cache de 1 ano (immutable), nosniff e Content-Length", async () => {
    const r = await call("sq", P("larga.png"));
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/jpeg");
    expect(r.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    const body = Buffer.from(await r.arrayBuffer());
    expect(Number(r.headers.get("content-length"))).toBe(body.length);
    expect((await sharp(body).metadata()).width).toBe(SIZE);
  });
  it("foto que fica original: cache curto (60 s), nunca 1 ano preso na URL da quadrada", async () => {
    const r = await call("sq", P("escura.png"));
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(r.headers.get("cache-control")).toBe("public, max-age=60");
  });
  it("HEAD responde os mesmos cabeçalhos sem corpo", async () => {
    const { HEAD } = await import("@/app/fotos/[v]/[w]/[...path]/route");
    const r = await HEAD(new Request("http://localhost/x"), { params: Promise.resolve({ v: "v1", w: "sq", path: P("larga.png") }) });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/jpeg");
    expect(Number(r.headers.get("content-length"))).toBeGreaterThan(0);
  });
  it("versão errada, token parecido, arquivo inexistente → 404 sem cache", async () => {
    for (const [w, parts, v] of [["sq", P("larga.png"), "v2"], ["sqq", P("larga.png"), "v1"], ["SQ", P("larga.png"), "v1"], ["sq", P("nao-existe.png"), "v1"]] as const) {
      const r = await call(w, [...parts], v);
      expect(r.status, `${v}/${w}`).toBe(404);
      expect(r.headers.get("cache-control")).toBe("no-store");
    }
  });
});

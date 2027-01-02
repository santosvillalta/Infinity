import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { photoVariants } from "@config/photo-variants";
import { SQUARE_HEIGHT, SQUARE_TYPE, SQUARE_WIDTH, squareImageUrl } from "../square-image";

let root: string;
vi.mock("@/integrations/storage/local/local-storage", () => ({ uploadRoot: () => root }));

describe("squareImageUrl: o endereço da foto quadrada para o Google", () => {
  it("foto no armazenamento local → /fotos/<versão>/sq/products/…", () => {
    expect(squareImageUrl("/uploads/products/abc123/8d4ef20f-1111.png")).toBe("/fotos/v1/sq/products/abc123/8d4ef20f-1111.png");
    expect(squareImageUrl("/uploads/products/abc/a.JPG")).toBe("/fotos/v1/sq/products/abc/a.JPG");
    expect([SQUARE_WIDTH, SQUARE_HEIGHT, SQUARE_TYPE]).toEqual([1200, 1200, "image/jpeg"]);
  });
  it("endereço novo quando a foto principal muda (o nome do arquivo original é único)", () => {
    expect(squareImageUrl("/uploads/products/p/aaaa.png")).not.toBe(squareImageUrl("/uploads/products/p/bbbb.png"));
  });
  it("URL de CDN, absoluta, outra pasta, travessia, logo de parceiro, vazio → undefined (ficam só os originais)", () => {
    for (const u of ["https://cdn.exemplo.com/p/a.png", "/uploads/p.jpg", "/uploads/products/../x.png", "/uploads/products/a/b.svg", "/uploads/partners/x/logo.png",
      "/uploads/_variantes/v1/480/products/a/b.png.webp", "", null, undefined]) {
      expect(squareImageUrl(u as string), String(u)).toBeUndefined();
    }
  });
  it("interruptor da quadrada desligado → undefined; interruptor geral das fotos desligado → undefined", async () => {
    for (const patch of [{ square: { ...photoVariants.square, enabled: false } }, { enabled: false }]) {
      vi.resetModules();
      vi.doMock("@config/photo-variants", async (orig) => { const m = await orig<typeof import("@config/photo-variants")>(); return { ...m, photoVariants: { ...m.photoVariants, ...patch } }; });
      const off = await import("../square-image");
      expect(off.squareImageUrl("/uploads/products/abc/a.png"), JSON.stringify(Object.keys(patch))).toBeUndefined();
      vi.doUnmock("@config/photo-variants");
    }
  });
});

describe("warmSquareImage: a quadrada fica pronta quando o robô lê a página, antes de ele buscar a imagem", { timeout: 30_000 }, () => {
  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), "fotos-sq-warm-"));
    await mkdir(path.join(root, "products", "p1"), { recursive: true });
    const foto = await sharp({ create: { width: 1600, height: 900, channels: 3, background: "#ffffff" } })
      .composite([{ input: await sharp({ create: { width: 900, height: 400, channels: 3, background: "#336699" } }).png().toBuffer(), left: 350, top: 250 }]).png().toBuffer();
    for (const n of ["a.png", "c.png"]) await writeFile(path.join(root, "products", "p1", n), foto);
  });
  afterAll(async () => { await rm(root, { recursive: true, force: true }); });

  const pronto = (n: string) => stat(path.join(root, "_variantes", "v1", "sq", "products", "p1", `${n}.jpg`)).then(() => true, () => false);

  it("gera a quadrada em segundo plano e devolve sem esperar (a página não atrasa); a 2ª chamada não refaz nada", async () => {
    vi.resetModules();
    const { warmSquareImage } = await import("../square-warm");
    const job = warmSquareImage("/uploads/products/p1/a.png");
    expect(job).toBeInstanceOf(Promise);
    await job;
    expect(await pronto("a.png")).toBe(true);
    await expect(warmSquareImage("/uploads/products/p1/a.png")).resolves.toBeUndefined();   // já esquentada neste processo: não faz nada
  });
  it("foto fora do armazenamento local, vazia ou inexistente: não faz nada e NUNCA lança", async () => {
    vi.resetModules();
    const { warmSquareImage } = await import("../square-warm");
    for (const u of ["https://cdn.exemplo.com/a.png", "", null, undefined, "/uploads/products/p1/nao-existe.png", "/uploads/products/../x.png"]) {
      await expect(warmSquareImage(u as string), String(u)).resolves.toBeUndefined();
    }
  });
  it("se o serviço falhar por dentro, a página segue (erro engolido, registrado sem caminho)", async () => {
    vi.resetModules();
    vi.doMock("../service", () => ({ variantService: () => ({ serve: async () => { throw Object.assign(new Error("disco"), { code: "EIO" }); } }) }));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { warmSquareImage } = await import("../square-warm");
    await expect(warmSquareImage("/uploads/products/p1/b.png")).resolves.toBeUndefined();
    expect(String(spy.mock.calls[0]?.[0])).toContain("[fotos]");
    expect(JSON.stringify(spy.mock.calls)).not.toContain("uploads/products");
    spy.mockRestore(); vi.doUnmock("../service");
  });
  it("interruptor desligado: não converte nada", async () => {
    vi.resetModules();
    vi.doMock("@config/photo-variants", async (orig) => { const m = await orig<typeof import("@config/photo-variants")>(); return { ...m, photoVariants: { ...m.photoVariants, square: { ...m.photoVariants.square, enabled: false } } }; });
    const { warmSquareImage } = await import("../square-warm");
    await expect(warmSquareImage("/uploads/products/p1/c.png")).resolves.toBeUndefined();
    expect(await pronto("c.png")).toBe(false);
    vi.doUnmock("@config/photo-variants");
  });
});

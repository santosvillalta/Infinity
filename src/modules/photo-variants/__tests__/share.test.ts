import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { photoVariants } from "@config/photo-variants";
import { createVariantService } from "../service";
import { SHARE_HEIGHT, SHARE_TYPE, SHARE_WIDTH, shareImageUrl } from "../share-image";

/**
 * Imagem de COMPARTILHAMENTO (Arq 50): JPEG 1200×630, ≤ 300 KB, foto inteira sobre fundo branco, pelo MESMO serviço das fotos leves.
 * Disco e sharp de verdade (pasta temporária): é a conversão, o limite de tamanho e o cache que estão sendo testados.
 */
let root: string;
const P = (name: string) => ["products", "p1", name];
const MAX = photoVariants.share.maxBytes;
/** a 1ª carga do sharp no vitest pode demorar no CI: o teto de 8 s da loja não é o que está sendo testado aqui */
const SLOW = 30_000;

/** Foto "de verdade": degradê, PNG grande (alguns MB), como o PNG de 1,87 MB do dono. */
async function bigPhoto(w = 1600, h = 1200) {
  const raw = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 3;
    raw[i] = (x * 255) / w; raw[i + 1] = (y * 255) / h; raw[i + 2] = ((x + y) * 255) / (w + h);
  }
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } }).png({ compressionLevel: 1 }).toBuffer();
}
const px = async (b: Buffer, x: number, y: number) => {
  const { data, info } = await sharp(b).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * info.channels; return [data[i], data[i + 1], data[i + 2]];
};

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "fotos-share-"));
  await mkdir(path.join(root, "products", "p1"), { recursive: true });
  await writeFile(path.join(root, "products", "p1", "grande.png"), await bigPhoto());
  await writeFile(path.join(root, "products", "p1", "pequena.png"), await sharp({ create: { width: 200, height: 100, channels: 3, background: "#cc1e3c" } }).png().toBuffer());
  await writeFile(path.join(root, "products", "p1", "alta.png"), await sharp({ create: { width: 600, height: 1800, channels: 3, background: "#0033cc" } }).png().toBuffer());
  await writeFile(path.join(root, "products", "p1", "transparente.png"), await sharp({ create: { width: 800, height: 800, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0 } } }).png().toBuffer());
  await writeFile(path.join(root, "products", "p1", "ruido.png"), await sharp(randomBytes(1200 * 630 * 3), { raw: { width: 1200, height: 630, channels: 3 } }).png({ compressionLevel: 1 }).toBuffer());
  await writeFile(path.join(root, "products", "p1", "estragada.png"), "isto não é uma imagem");
});
afterAll(async () => { await rm(root, { recursive: true, force: true }); });

describe("serve(…, 'og'): JPEG leve 1200×630", { timeout: 30_000 }, () => {
  it("foto grande vira JPEG 1200×630 de até 300 KB, bem menor que o original, guardado em _variantes/<v>/og", async () => {
    const svc = createVariantService({ root, timeoutMs: SLOW });
    const original = await readFile(path.join(root, "products", "p1", "grande.png"));
    const r = await svc.serve(P("grande.png"), "og");
    expect(r.kind).toBe("variant");
    if (r.kind !== "variant") return;
    expect(r.contentType).toBe("image/jpeg");
    const meta = await sharp(r.data).metadata();
    expect(meta.format).toBe("jpeg"); expect(meta.width).toBe(1200); expect(meta.height).toBe(630);
    expect(r.data.length).toBeLessThanOrEqual(MAX);
    expect(r.data.length).toBeLessThan(original.length / 4);
    const files: string[] = [];
    const walk = async (d: string) => { for (const e of await readdir(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) await walk(f); else files.push(f); } };
    await walk(path.join(root, "_variantes"));
    expect(files).toEqual([path.join(root, "_variantes", "v1", "og", "products", "p1", "grande.png.jpg")]);
    expect(await readFile(path.join(root, "products", "p1", "grande.png"))).toEqual(original);   // original intacto
  });
  it("2ª visita lê do disco sem converter de novo", async () => {
    let calls = 0;
    const svc = createVariantService({ root, timeoutMs: SLOW, convertShare: async (b) => { calls++; return sharp(b).resize(1200, 630, { fit: "contain", background: "#fff" }).jpeg().toBuffer(); } });
    await svc.serve(P("pequena.png"), "og"); await svc.serve(P("pequena.png"), "og");
    expect(calls).toBe(1);
  });
  it("foto pequena também sai 1200×630 (tamanho declarado nas metas é sempre verdadeiro)", async () => {
    const r = await createVariantService({ root, timeoutMs: SLOW }).serve(P("pequena.png"), "og");
    expect(r.kind).toBe("variant");
    if (r.kind === "variant") { const m = await sharp(r.data).metadata(); expect([m.width, m.height]).toEqual([SHARE_WIDTH, SHARE_HEIGHT]); }
  });
  it("foto alta NÃO é cortada: ela inteira cabe na altura e as laterais ficam brancas", async () => {
    const r = await createVariantService({ root, timeoutMs: SLOW }).serve(P("alta.png"), "og");
    expect(r.kind).toBe("variant");
    if (r.kind !== "variant") return;
    const [rr, , b] = await px(r.data, 600, 315);             // centro = azul da foto
    expect(b).toBeGreaterThan(150); expect(rr).toBeLessThan(80);
    const [lr, lg, lb] = await px(r.data, 20, 315);            // lateral = fundo branco
    expect(Math.min(lr, lg, lb)).toBeGreaterThan(240);
  });
  it("PNG com transparência fica sobre BRANCO (nunca preto, que é o que o JPEG faria sem achatar)", async () => {
    const r = await createVariantService({ root, timeoutMs: SLOW }).serve(P("transparente.png"), "og");
    expect(r.kind).toBe("variant");
    if (r.kind !== "variant") return;
    const c = await px(r.data, 600, 315);
    expect(Math.min(...c)).toBeGreaterThan(240);
  });
  it("foto difícil (ruído puro, o pior caso do JPEG): a qualidade desce em degraus até caber em 300 KB", async () => {
    const r = await createVariantService({ root, timeoutMs: SLOW }).serve(P("ruido.png"), "og");
    expect(r.kind).toBe("variant");
    if (r.kind === "variant") { expect(r.data.length).toBeLessThanOrEqual(MAX); expect((await sharp(r.data).metadata()).format).toBe("jpeg"); }
  });
  it("se mesmo assim passar de 300 KB → ORIGINAL (como hoje), sem gravar no cache — nunca um JPEG pesado sob a URL da prévia", async () => {
    await writeFile(path.join(root, "products", "p1", "pesada.png"), await sharp({ create: { width: 300, height: 300, channels: 3, background: "#888" } }).png().toBuffer());
    const svc = createVariantService({ root, timeoutMs: SLOW, convertShare: async () => Buffer.alloc(MAX + 1, 1) });
    const r = await svc.serve(P("pesada.png"), "og");
    expect(r.kind).toBe("original");
    if (r.kind === "original") expect(r.contentType).toBe("image/png");
    await expect(readFile(path.join(root, "_variantes", "v1", "og", "products", "p1", "pesada.png.jpg"))).rejects.toThrow();   // nada gravado no cache
  });
  it("foto estragada → original (nunca imagem quebrada)", async () => {
    const r = await createVariantService({ root, timeoutMs: SLOW }).serve(P("estragada.png"), "og");
    expect(r.kind).toBe("original");
  });
  it("o mesmo caminho validado: travessia, SVG e variante de variante continuam 404", async () => {
    const svc = createVariantService({ root, timeoutMs: SLOW });
    for (const parts of [["products", "..", "p1", "grande.png"], ["products", "p1", "a.svg"], ["_variantes", "v1", "og", "products", "p1", "grande.png.jpg"], ["products", "p1", "grande.png.jpg"]]) {
      expect((await svc.serve(parts, "og")).kind, parts.join("|")).toBe("notfound");
    }
  });
});

describe("shareImageUrl: o endereço da imagem de compartilhamento", () => {
  it("foto no armazenamento local → /fotos/<versão>/og/products/…", () => {
    expect(shareImageUrl("/uploads/products/abc123/8d4ef20f-1111.png")).toBe("/fotos/v1/og/products/abc123/8d4ef20f-1111.png");
    expect(shareImageUrl("/uploads/products/abc/a.JPG")).toBe("/fotos/v1/og/products/abc/a.JPG");
    expect(SHARE_TYPE).toBe("image/jpeg");
  });
  it("URL de CDN, absoluta, outra pasta, travessia, vazio → undefined (fica o original, como hoje)", () => {
    for (const u of ["https://cdn.exemplo.com/p/a.png", "/uploads/p.jpg", "/uploads/products/../x.png", "/uploads/products/a/b.svg", "/uploads/_variantes/v1/480/products/a/b.png.webp", "", null, undefined]) {
      expect(shareImageUrl(u as string), String(u)).toBeUndefined();
    }
  });
  it("interruptor desligado → undefined", async () => {
    vi.resetModules();
    vi.doMock("@config/photo-variants", async (orig) => { const m = await orig<typeof import("@config/photo-variants")>(); return { ...m, photoVariants: { ...m.photoVariants, enabled: false } }; });
    const off = await import("../share-image");
    expect(off.shareImageUrl("/uploads/products/abc/a.png")).toBeUndefined();
    vi.doUnmock("@config/photo-variants");
  });
});

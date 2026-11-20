import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createVariantService, Limiter } from "../service";

/** Disco de verdade (pasta temporária) e sharp de verdade: é a conversão, a escrita atômica e as travas que estão sendo testadas. */
let root: string;
let outside: string;
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const P = (name: string) => ["products", "p1", name];

async function png(w = 1200, h = 800) {
  return sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 30, b: 60 } } }).png().toBuffer();
}
const realConvert = async (b: Buffer, w: number) => sharp(b).resize({ width: w, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
const files = async (dir: string): Promise<string[]> => {
  const out: string[] = [];
  const walk = async (d: string) => { for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) { const f = path.join(d, e.name); if (e.isDirectory()) await walk(f); else out.push(f); } };
  await walk(dir); return out;
};

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "fotos-root-"));
  outside = await mkdtemp(path.join(tmpdir(), "fotos-fora-"));
  await mkdir(path.join(root, "products", "p1"), { recursive: true });
  await writeFile(path.join(root, "products", "p1", "a.png"), await png());
  await writeFile(path.join(root, "products", "p1", "estragada.png"), "isto não é uma imagem");
  await writeFile(path.join(outside, "segredo.png"), await png(50, 50));
});
afterAll(async () => { await rm(root, { recursive: true, force: true }); await rm(outside, { recursive: true, force: true }); });

describe("gera a variante, guarda em disco e não toca no original", () => {
  it("1ª visita converte para WebP na largura pedida; 2ª lê do disco sem converter de novo", async () => {
    let calls = 0;
    const svc = createVariantService({ root, convert: async (b, w) => { calls++; return realConvert(b, w); } });
    const before = sha(await readFile(path.join(root, "products", "p1", "a.png")));
    const r1 = await svc.serve(P("a.png"), 480);
    expect(r1.kind).toBe("variant");
    if (r1.kind !== "variant") return;
    const meta = await sharp(r1.data).metadata();
    expect(meta.format).toBe("webp"); expect(meta.width).toBe(480);
    expect(r1.data.length).toBeLessThan((await readFile(path.join(root, "products", "p1", "a.png"))).length);
    expect(await files(path.join(root, "_variantes"))).toEqual([path.join(root, "_variantes", "v1", "480", "products", "p1", "a.png.webp")]);
    const r2 = await svc.serve(P("a.png"), 480);
    expect(r2.kind).toBe("variant"); expect(calls).toBe(1);
    expect(sha(await readFile(path.join(root, "products", "p1", "a.png")))).toBe(before);   // original intacto
  });
  it("não aumenta foto pequena (largura do original é o teto)", async () => {
    await writeFile(path.join(root, "products", "p1", "pequena.png"), await png(200, 100));
    const r = await createVariantService({ root }).serve(P("pequena.png"), 960);
    expect(r.kind).toBe("variant");
    if (r.kind === "variant") expect((await sharp(r.data).metadata()).width).toBe(200);
  });
  it("original trocado depois (mais novo que a variante) refaz a variante", async () => {
    await writeFile(path.join(root, "products", "p1", "troca.png"), await png(1000, 500));
    let calls = 0;
    const svc = createVariantService({ root, convert: async (b, w) => { calls++; return realConvert(b, w); } });
    await svc.serve(P("troca.png"), 320);
    const novo = new Date(Date.now() + 60_000);
    await utimes(path.join(root, "products", "p1", "troca.png"), novo, novo);
    await svc.serve(P("troca.png"), 320);
    expect(calls).toBe(2);
  });
});

describe("pedidos ao mesmo tempo", () => {
  it("5 pedidos iguais dividem UMA conversão e todos recebem a mesma variante; nenhum .tmp sobra", async () => {
    await writeFile(path.join(root, "products", "p1", "igual.png"), await png());
    let calls = 0;
    const svc = createVariantService({ root, convert: async (b, w) => { calls++; await new Promise((r) => setTimeout(r, 40)); return realConvert(b, w); } });
    const rs = await Promise.all(Array.from({ length: 5 }, () => svc.serve(P("igual.png"), 640)));
    expect(calls).toBe(1);
    expect(new Set(rs.map((r) => (r.kind === "variant" ? sha(r.data) : r.kind))).size).toBe(1);
    expect(rs.every((r) => r.kind === "variant")).toBe(true);
    expect((await files(root)).filter((f) => f.endsWith(".tmp"))).toEqual([]);
    expect(svc.pending).toBe(0);
  });
  it("dois serviços (dois processos) pedindo o mesmo arquivo ao mesmo tempo: escrita atômica, arquivo final íntegro", async () => {
    await writeFile(path.join(root, "products", "p1", "dois.png"), await png());
    const slow = async (b: Buffer, w: number) => { await new Promise((r) => setTimeout(r, 30)); return realConvert(b, w); };
    const [a, b] = [createVariantService({ root, convert: slow }), createVariantService({ root, convert: slow })];
    const [ra, rb] = await Promise.all([a.serve(P("dois.png"), 960), b.serve(P("dois.png"), 960)]);
    expect([ra.kind, rb.kind]).toEqual(["variant", "variant"]);
    const final = await readFile(path.join(root, "_variantes", "v1", "960", "products", "p1", "dois.png.webp"));
    expect((await sharp(final).metadata()).format).toBe("webp");
    expect((await files(root)).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });
  it("no máximo N conversões ao mesmo tempo (as outras esperam na fila)", async () => {
    for (let i = 0; i < 6; i++) await writeFile(path.join(root, "products", "p1", `fila${i}.png`), await png(300, 200));
    let now = 0, peak = 0;
    const svc = createVariantService({ root, limiter: new Limiter(2), timeoutMs: 5000, convert: async (b, w) => { now++; peak = Math.max(peak, now); await new Promise((r) => setTimeout(r, 40)); now--; return realConvert(b, w); } });
    const rs = await Promise.all(Array.from({ length: 6 }, (_, i) => svc.serve(P(`fila${i}.png`), 320)));
    expect(peak).toBe(2);
    expect(rs.every((r) => r.kind === "variant")).toBe(true);
  });
});

describe("falhou ou demorou: devolve o ORIGINAL (nunca imagem quebrada)", () => {
  it("conversão que dá erro → original", async () => {
    const svc = createVariantService({ root, convert: async () => { throw new Error("boom"); } });
    const r = await svc.serve(P("a.png"), 640);
    expect(r.kind).toBe("original");
    if (r.kind === "original") { expect(r.contentType).toBe("image/png"); expect(sha(r.data)).toBe(sha(await readFile(path.join(root, "products", "p1", "a.png")))); }
    expect((await files(root)).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });
  it("conversão que passa do tempo → original, e a vaga da fila é liberada", async () => {
    const limiter = new Limiter(1);
    const svc = createVariantService({ root, limiter, timeoutMs: 60, convert: () => new Promise<Buffer>((r) => setTimeout(() => r(Buffer.from("x")), 300)) });
    const t0 = Date.now();
    const r = await svc.serve(P("a.png"), 1280);
    expect(r.kind).toBe("original");
    expect(Date.now() - t0).toBeLessThan(250);
    await new Promise((res) => setTimeout(res, 350));
    expect(limiter.running).toBe(0);
  });
  it("fila cheia por tempo demais → quem espera recebe o original", async () => {
    await writeFile(path.join(root, "products", "p1", "espera1.png"), await png(300, 200));
    await writeFile(path.join(root, "products", "p1", "espera2.png"), await png(300, 200));
    const svc = createVariantService({ root, limiter: new Limiter(1), timeoutMs: 80, convert: async (b, w) => { await new Promise((r) => setTimeout(r, 400)); return realConvert(b, w); } });
    const [a, b] = await Promise.all([svc.serve(P("espera1.png"), 320), svc.serve(P("espera2.png"), 320)]);
    expect([a.kind, b.kind]).toEqual(["original", "original"]);
  });
  it("arquivo que não é imagem com extensão .png → original (mesmo que o /uploads serviria), não quebra", async () => {
    const r = await createVariantService({ root }).serve(P("estragada.png"), 480);
    expect(r.kind).toBe("original");
    expect(await files(path.join(root, "_variantes", "v1", "480", "products", "p1")).then((f) => f.some((x) => x.includes("estragada")))).toBe(false);
  });
});

describe("recusas (404)", () => {
  const svc = () => createVariantService({ root });
  it("arquivo inexistente", async () => { expect((await svc().serve(P("nao-existe.png"), 480)).kind).toBe("notfound"); });
  it("pasta no lugar do arquivo", async () => { await mkdir(path.join(root, "products", "p1", "pasta.png"), { recursive: true }); expect((await svc().serve(P("pasta.png"), 480)).kind).toBe("notfound"); });
  it("travessia, absoluto, extensão falsa e variante de variante nunca chegam ao disco", async () => {
    for (const parts of [["products", "..", "..", "x.png"], ["products", "p1", "..", "p1", "a.png"], ["/etc/passwd"], ["products", "p1", "a.svg"], ["products", "p1", "a.png.svg"],
      ["_variantes", "v1", "480", "products", "p1", "a.png.webp"], ["products", "p1", "a.png.webp"], ["products", "%2e%2e", "a.png"], ["products", "p1", "a\\..\\a.png"]]) {
      expect((await svc().serve(parts, 480)).kind, parts.join("|")).toBe("notfound");
    }
  });
  it("variante já gerada NÃO é servida como se fosse original (a pasta _variantes está fora de alcance)", async () => {
    await createVariantService({ root }).serve(P("a.png"), 320);
    expect((await svc().serve(["_variantes", "v1", "320", "products", "p1", "a.png.webp"], 320)).kind).toBe("notfound");
    expect((await svc().serve(["products", "p1", "a.png.webp"], 320)).kind).toBe("notfound");
  });
  it("symlink dentro de products que aponta para FORA da pasta de uploads é recusado", async (ctx) => {
    try { await symlink(path.join(outside, "segredo.png"), path.join(root, "products", "p1", "link-fora.png")); } catch { ctx.skip(); return; }   // Windows sem privilégio de symlink
    expect((await svc().serve(P("link-fora.png"), 480)).kind).toBe("notfound");
  });
  it("pasta de produto que é atalho (junction/symlink de pasta) para FORA da pasta de uploads é recusada (funciona também no Windows, sem privilégio)", async (ctx) => {
    try { await symlink(outside, path.join(root, "products", "p-fora"), "junction"); } catch { ctx.skip(); return; }
    expect((await svc().serve(["products", "p-fora", "segredo.png"], 480)).kind).toBe("notfound");
    expect((await files(path.join(root, "_variantes"))).some((f) => f.includes("p-fora"))).toBe(false);
  });
  it("symlink que aponta para dentro da pasta de variantes é recusado", async (ctx) => {
    await createVariantService({ root }).serve(P("a.png"), 640);
    try { await symlink(path.join(root, "_variantes", "v1", "640", "products", "p1", "a.png.webp"), path.join(root, "products", "p1", "link-var.webp")); } catch { ctx.skip(); return; }
    expect((await svc().serve(P("link-var.webp"), 480)).kind).toBe("notfound");
  });
});

describe("Limiter", () => {
  it("quem não consegue vaga a tempo recebe null e a fila não trava", async () => {
    const l = new Limiter(1);
    const first = l.run(() => new Promise<string>((r) => setTimeout(() => r("ok"), 80)), 1000);
    expect(await l.run(async () => "nunca", 20)).toBeNull();
    expect(await first).toBe("ok");
    expect(await l.run(async () => "depois", 20)).toBe("depois");
    expect(l.running).toBe(0); expect(l.waiting).toBe(0);
  });
  it("tarefa que dá erro libera a vaga", async () => {
    const l = new Limiter(1);
    await expect(l.run(async () => { throw new Error("x"); }, 10)).rejects.toThrow("x");
    expect(await l.run(async () => 1, 10)).toBe(1);
  });
});

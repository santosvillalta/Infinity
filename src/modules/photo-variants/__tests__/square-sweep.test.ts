import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, beforeAll, afterAll, describe, expect, it, vi } from "vitest";

/**
 * Esquentar as fotos quadradas ao montar o mapa do site (Arq 43; docs/03-funcionalidades/FOTO_QUADRADA_NO_GOOGLE.md §5): o robô lê o mapa antes de buscar as imagens, então a
 * varredura deixa a principal de cada produto pronta, UMA por vez e com pausa (não ocupa a fila única de conversão), sem esperar e sem poder falhar o mapa.
 */
let root: string;
vi.mock("@/integrations/storage/local/local-storage", () => ({ uploadRoot: () => root }));
const SITE = "https://infinityled.com.br";
const sq = (pasta: string, arq: string) => `${SITE}/fotos/v1/sq/products/${pasta}/${arq}`;
const pronto = (pasta: string, arq: string) => stat(path.join(root, "_variantes", "v1", "sq", "products", pasta, `${arq}.jpg`)).then(() => true, () => false);

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "fotos-sq-sweep-"));
  const foto = await sharp({ create: { width: 1600, height: 900, channels: 3, background: "#ffffff" } })
    .composite([{ input: await sharp({ create: { width: 900, height: 400, channels: 3, background: "#336699" } }).png().toBuffer(), left: 350, top: 250 }]).png().toBuffer();
  for (const p of ["p1", "p2", "p3"]) { await mkdir(path.join(root, "products", p), { recursive: true }); await writeFile(path.join(root, "products", p, "f.png"), foto); }
});
afterAll(async () => { await rm(root, { recursive: true, force: true }); });
afterEach(() => { vi.doUnmock("../service"); vi.doUnmock("@config/photo-variants"); vi.resetModules(); });

describe("warmSquareSweep: varredura do mapa do site", { timeout: 60_000 }, () => {
  it("deixa pronta a quadrada de cada endereço sq válido; ignora o resto sem lançar", async () => {
    vi.resetModules();
    const { warmSquareSweep } = await import("../square-warm");
    await warmSquareSweep([sq("p1", "f.png"), sq("p2", "f.png"), undefined, `${SITE}/uploads/products/p1/f.png`, `${SITE}/fotos/v1/480/products/p3/f.png`,
      `${SITE}/fotos/v1/sq/products/../x.png`, `${SITE}/fotos/v1/sq/partners/p1/f.png`, "não é endereço", `${SITE}/fotos/v1/sq/products/p1/%E0%A4%A.png`], 0);
    expect(await pronto("p1", "f.png")).toBe(true);
    expect(await pronto("p2", "f.png")).toBe(true);
    expect(await pronto("p3", "f.png")).toBe(false);   // o endereço de p3 era de largura 480, não sq
  });

  it("UMA foto por vez, com pausa entre as conversões (não ocupa a fila dos visitantes)", async () => {
    const eventos: string[] = [];
    let ativas = 0, pico = 0;
    vi.resetModules();
    vi.doMock("../service", () => ({ variantService: () => ({ serve: async (parts: string[]) => { ativas++; pico = Math.max(pico, ativas); eventos.push(`ini:${parts[1]}:${Date.now()}`); await new Promise((r) => setTimeout(r, 20)); ativas--; eventos.push(`fim:${parts[1]}:${Date.now()}`); return { kind: "variant" }; } }) }));
    const { warmSquareSweep } = await import("../square-warm");
    await warmSquareSweep([sq("a1", "f.png"), sq("a2", "f.png"), sq("a3", "f.png")], 60);
    expect(pico).toBe(1);
    const t = (tag: string) => Number(eventos.find((e) => e.startsWith(tag))!.split(":")[2]);
    expect(t("ini:a2") - t("fim:a1")).toBeGreaterThanOrEqual(50);
    expect(t("ini:a3") - t("fim:a2")).toBeGreaterThanOrEqual(50);
  });

  it("só uma varredura por vez: o mapa lido 10 vezes seguidas não empilha trabalho", async () => {
    let chamadas = 0;
    vi.resetModules();
    vi.doMock("../service", () => ({ variantService: () => ({ serve: async () => { chamadas++; await new Promise((r) => setTimeout(r, 40)); return { kind: "variant" }; } }) }));
    const { warmSquareSweep } = await import("../square-warm");
    const urls = [sq("b1", "f.png"), sq("b2", "f.png")];
    await Promise.all(Array.from({ length: 10 }, () => warmSquareSweep(urls, 0)));
    expect(chamadas).toBe(2);
  });

  it("uma foto já esquentada neste processo não é pedida de novo; foto repetida na lista vale uma vez", async () => {
    let chamadas = 0;
    vi.resetModules();
    vi.doMock("../service", () => ({ variantService: () => ({ serve: async () => { chamadas++; return { kind: "variant" }; } }) }));
    const { warmSquareSweep } = await import("../square-warm");
    await warmSquareSweep([sq("c1", "f.png"), sq("c1", "f.png")], 0);
    await warmSquareSweep([sq("c1", "f.png")], 0);
    expect(chamadas).toBe(1);
  });

  it("no máximo 200 fotos por varredura", async () => {
    let chamadas = 0;
    vi.resetModules();
    vi.doMock("../service", () => ({ variantService: () => ({ serve: async () => { chamadas++; return { kind: "variant" }; } }) }));
    const { warmSquareSweep, SWEEP_MAX } = await import("../square-warm");
    await warmSquareSweep(Array.from({ length: 260 }, (_, i) => sq(`m${i}`, "f.png")), 0);
    expect(SWEEP_MAX).toBe(200);
    expect(chamadas).toBe(200);
  });

  it("uma falha no meio não derruba a varredura nem lança: as outras seguem", async () => {
    const vistas: string[] = [];
    vi.resetModules();
    vi.doMock("../service", () => ({ variantService: () => ({ serve: async (parts: string[]) => { vistas.push(parts[1]); if (parts[1] === "d2") throw Object.assign(new Error("disco"), { code: "EIO" }); return { kind: "variant" }; } }) }));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { warmSquareSweep } = await import("../square-warm");
    await expect(warmSquareSweep([sq("d1", "f.png"), sq("d2", "f.png"), sq("d3", "f.png")], 0)).resolves.toBeUndefined();
    expect(vistas).toEqual(["d1", "d2", "d3"]);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("products/");
    spy.mockRestore();
  });

  it("interruptor desligado: a varredura não faz nada", async () => {
    let chamadas = 0;
    vi.resetModules();
    vi.doMock("@config/photo-variants", async (orig) => { const m = await orig<typeof import("@config/photo-variants")>(); return { ...m, photoVariants: { ...m.photoVariants, square: { ...m.photoVariants.square, enabled: false } } }; });
    vi.doMock("../service", () => ({ variantService: () => ({ serve: async () => { chamadas++; return { kind: "variant" }; } }) }));
    const { warmSquareSweep } = await import("../square-warm");
    await warmSquareSweep([sq("e1", "f.png")], 0);
    expect(chamadas).toBe(0);
  });
});

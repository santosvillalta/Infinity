/**
 * Lista de Clientes rápida (docs/03-funcionalidades/LISTA_CLIENTES_RAPIDA.md): guardador dos números do topo. Relógio falso, sem banco.
 * Regras: fresco = não recalcula; velho = entrega o guardado e renova em segundo plano (uma renovação por vez); falha = mantém o anterior
 * e não tenta de novo antes do intervalo; passou do limite ou primeira vez = calcula na hora (e quem chega junto espera a MESMA conta).
 */
import { describe, expect, it, vi } from "vitest";
import { createSwrCache } from "../overview-cache";

const TTL = 60_000, MAX = 600_000;
function montar() {
  let t = 1_000_000;
  const onError = vi.fn();
  const cache = createSwrCache<number>({ ttlMs: TTL, maxStaleMs: MAX, clock: () => t, onError });
  return { cache, onError, passa: (ms: number) => { t += ms; } };
}
const soltar = () => new Promise<void>((r) => setImmediate(r));

describe("guardador dos números do topo", () => {
  it("primeira vez calcula; dentro do prazo entrega o guardado sem calcular de novo", async () => {
    const { cache, passa } = montar(); const load = vi.fn(async () => 7);
    expect(await cache.get(load)).toBe(7); passa(TTL - 1);
    expect(await cache.get(load)).toBe(7);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("depois do prazo entrega o guardado na hora e renova em segundo plano, uma vez só, mesmo com vários abrindo", async () => {
    const { cache, passa } = montar(); let n = 0; let soltarCalculo!: () => void;
    const load = vi.fn(() => new Promise<number>((r) => { n += 1; const v = n; if (v === 1) r(v); else soltarCalculo = () => r(v); }));
    expect(await cache.get(load)).toBe(1); passa(TTL + 1);
    const [a, b, c] = await Promise.all([cache.get(load), cache.get(load), cache.get(load)]);
    expect([a, b, c]).toEqual([1, 1, 1]);                      // ninguém esperou a renovação
    expect(load).toHaveBeenCalledTimes(2);                      // 1 inicial + 1 renovação (não 3)
    soltarCalculo(); await soltar();
    expect(await cache.get(load)).toBe(2);                      // a renovação entrou
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("renovação que falha mantém o número anterior, avisa e só tenta de novo depois do intervalo", async () => {
    const { cache, passa, onError } = montar(); let modo: "ok" | "falha" = "ok";
    const load = vi.fn(async () => { if (modo === "falha") throw new Error("banco lento"); return 5; });
    await cache.get(load); passa(TTL + 1); modo = "falha";
    expect(await cache.get(load)).toBe(5); await soltar();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(await cache.get(load)).toBe(5); await soltar();     // dentro do intervalo: não martela o banco
    expect(load).toHaveBeenCalledTimes(2);
    passa(10_001); modo = "ok"; load.mockResolvedValueOnce(9);
    expect(await cache.get(load)).toBe(5); await soltar();     // devolve o guardado e renova
    expect(await cache.get(load)).toBe(9);
  });

  it("passou do limite: calcula na hora e quem chega junto espera a mesma conta", async () => {
    const { cache, passa } = montar(); let n = 0;
    const load = vi.fn(async () => { n += 1; await soltar(); return n; });
    await cache.get(load); passa(MAX + 1);
    const [a, b] = await Promise.all([cache.get(load), cache.get(load)]);
    expect(a).toBe(2); expect(b).toBe(2); expect(load).toHaveBeenCalledTimes(2);
  });

  it("sem valor guardado e com falha: o erro aparece (nunca um zero inventado); a próxima tentativa calcula de novo", async () => {
    const { cache } = montar(); const load = vi.fn<() => Promise<number>>().mockRejectedValueOnce(new Error("fora")).mockResolvedValueOnce(3);
    await expect(cache.get(load)).rejects.toThrow("fora");
    expect(await cache.get(load)).toBe(3);
  });

  it("o prazo cresce com o custo: conta que levou 30 s fica fresca por 5 min; o limite de velho acompanha", async () => {
    let t = 1_000_000; const cache = createSwrCache<number>({ ttlMs: TTL, maxStaleMs: MAX, clock: () => t });
    const lenta = vi.fn(async () => { t += 30_000; return 1; });
    await cache.get(lenta); t += 299_000;
    await cache.get(lenta); expect(lenta).toHaveBeenCalledTimes(1);            // 299 s < 10 × 30 s: ainda fresco
    t += 2_000; await cache.get(lenta); await soltar(); expect(lenta).toHaveBeenCalledTimes(2);   // passou de 300 s: renova
    t += 1_700_000;                                                           // 3 × 300 s = 900 s é o limite de velho (> 600 s padrão)
    t += 0; const depois = vi.fn(async () => 2); expect(await cache.get(depois)).toBe(2); expect(depois).toHaveBeenCalledTimes(1);
  });

  it("clear() esquece o guardado (usado pelos testes)", async () => {
    const { cache } = montar(); const load = vi.fn(async () => 1);
    await cache.get(load); cache.clear(); await cache.get(load);
    expect(load).toHaveBeenCalledTimes(2);
  });
});

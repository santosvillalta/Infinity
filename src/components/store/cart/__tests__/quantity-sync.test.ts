import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQuantitySync, type SaveResult } from "../quantity-sync";

/** R-243 — a fila das quantidades: junta cliques, grava uma por vez e só confia no que o servidor respondeu. */
function setup() {
  const calls: [string, number][] = [];
  const answers: ((r: SaveResult | Error) => void)[] = [];
  const refused: string[] = [];
  const noAnswer: string[] = [];
  const sync = createQuantitySync({
    save: (id, q) => { calls.push([id, q]); return new Promise((ok, fail) => answers.push((r) => (r instanceof Error ? fail(r) : ok(r)))); },
    onRefused: (id, msg) => refused.push(`${id}:${msg}`),
    onNoAnswer: (id) => noAnswer.push(id),
  });
  const answer = async (r: SaveResult | Error = { ok: true }) => { answers.shift()!(r); await vi.advanceTimersByTimeAsync(0); };
  return { sync, calls, answer, refused, noAnswer };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("fila das quantidades do carrinho", () => {
  it("cliques seguidos viram uma gravação, com o último número", async () => {
    const { sync, calls, answer } = setup();
    for (const q of [2, 3, 4, 5, 6]) { sync.request("a", q, 1); await vi.advanceTimersByTimeAsync(100); }
    expect(calls).toEqual([]);
    expect(sync.value("a")).toBe(6);
    await vi.advanceTimersByTimeAsync(600);
    expect(calls).toEqual([["a", 6]]);
    await answer();
    expect(sync.pending()).toBe(false);
  });

  it("nunca duas gravações da mesma linha: o que mudou durante a primeira vai depois, só o último", async () => {
    const { sync, calls, answer } = setup();
    sync.request("a", 2, 1); await vi.advanceTimersByTimeAsync(600);
    sync.request("a", 3, 1); sync.request("a", 4, 1); await vi.advanceTimersByTimeAsync(600);
    expect(calls).toEqual([["a", 2]]);
    await answer();
    expect(calls).toEqual([["a", 2], ["a", 4]]);
    expect(sync.pending()).toBe(true);
    await answer();
    expect(sync.pending()).toBe(false);
  });

  it("voltou ao número confirmado antes de gravar: não grava", async () => {
    const { sync, calls } = setup();
    sync.request("a", 2, 1); sync.request("a", 1, 1); await vi.advanceTimersByTimeAsync(600);
    expect(calls).toEqual([]);
    expect(sync.pending()).toBe(false);
  });

  it("recusa: volta ao confirmado, com a mensagem, e não insiste", async () => {
    const { sync, calls, answer, refused } = setup();
    sync.request("a", 9, 1); await vi.advanceTimersByTimeAsync(600);
    await answer({ error: "Só há 2." });
    expect(sync.value("a")).toBeNull();
    expect(refused).toEqual(["a:Só há 2."]);
    expect(sync.pending()).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it("falha de rede ou silêncio por 10 s: não supõe nada e libera", async () => {
    const um = setup();
    um.sync.request("a", 2, 1); await vi.advanceTimersByTimeAsync(600);
    await um.answer(new Error("rede"));
    expect(um.noAnswer).toEqual(["a"]);
    expect(um.sync.value("a")).toBeNull();

    const dois = setup();
    dois.sync.request("a", 2, 1); await vi.advanceTimersByTimeAsync(600);
    await vi.advanceTimersByTimeAsync(9_900);
    expect(dois.sync.pending()).toBe(true);
    await vi.advanceTimersByTimeAsync(200);
    expect(dois.sync.pending()).toBe(false);
    expect(dois.noAnswer).toEqual(["a"]);
    await dois.answer();                       // resposta atrasada: ignorada
    expect(dois.sync.value("a")).toBeNull();
  });

  it("várias linhas: a pendência é do carrinho inteiro; gravar já envia todas", async () => {
    const { sync, calls, answer } = setup();
    sync.request("a", 2, 1); sync.request("b", 5, 4);
    sync.flushAll(); await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual([["a", 2], ["b", 5]]);
    await answer();
    expect(sync.pending()).toBe(true);
    await answer();
    expect(sync.pending()).toBe(false);
  });

  it("remover cancela o que estava pendente e ignora a resposta que ainda vier", async () => {
    const { sync, calls, answer, refused } = setup();
    sync.request("a", 2, 1); sync.cancel("a"); await vi.advanceTimersByTimeAsync(600);
    expect(calls).toEqual([]);
    sync.request("a", 3, 1); await vi.advanceTimersByTimeAsync(600);
    sync.cancel("a"); await answer({ error: "tarde demais" });
    expect(refused).toEqual([]);
    expect(sync.pending()).toBe(false);
  });
});

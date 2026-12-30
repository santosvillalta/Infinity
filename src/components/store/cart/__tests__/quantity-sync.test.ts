import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQuantitySync, type SaveResult } from "../quantity-sync";

/** R-243 — a fila das quantidades: junta cliques, grava uma por vez e só confia no que o servidor respondeu. */
function setup(opts: { onNoAnswer?: (id: string) => Promise<unknown> | void; ceilingMs?: number } = {}) {
  const calls: [string, number | "remover"][] = [];
  const answers: ((r: SaveResult | Error) => void)[] = [];
  const refused: string[] = [];
  const noAnswer: string[] = [];
  const sync = createQuantitySync({
    save: (id, q) => { calls.push([id, q]); return new Promise((ok, fail) => answers.push((r) => (r instanceof Error ? fail(r) : ok(r)))); },
    remove: (id) => { calls.push([id, "remover"]); return new Promise((ok, fail) => answers.push((r) => (r instanceof Error ? fail(r) : ok(r)))); },
    onRefused: (id, msg) => refused.push(`${id}:${msg}`),
    onNoAnswer: (id) => { noAnswer.push(id); return opts.onNoAnswer?.(id); },
    ceilingMs: opts.ceilingMs,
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
    expect(calls).toEqual([["a", 2]]);          // uma por vez: a segunda só sai quando a primeira volta
    await answer();
    expect(calls).toEqual([["a", 2], ["b", 5]]);
    expect(sync.pending()).toBe(true);
    await answer();
    expect(sync.pending()).toBe(false);
  });

  it("remover cancela o que estava pendente e ignora a resposta que ainda vier", async () => {
    const { sync, calls, answer, refused } = setup();
    sync.request("a", 2, 1); sync.remove("a"); await vi.advanceTimersByTimeAsync(600);
    expect(calls).toEqual([["a", "remover"]]);          // o número que esperava não vai mais
    await answer();
    sync.request("a", 3, 1); await vi.advanceTimersByTimeAsync(600);
    sync.remove("a"); await answer({ error: "tarde demais" });
    expect(refused).toEqual([]);
    expect(calls.slice(1)).toEqual([["a", 3], ["a", "remover"]]);
    await answer();
    expect(sync.pending()).toBe(false);
  });

  // r293 B2: o prazo é de cada gravação, contado quando ela sai — não o da fila
  it("três linhas lentas, uma depois da outra: nenhuma passa do prazo", async () => {
    const { sync, answer, noAnswer } = setup();
    sync.request("a", 2, 1); sync.request("b", 2, 1); sync.request("c", 2, 1); sync.flushAll();
    for (let i = 0; i < 3; i++) { await vi.advanceTimersByTimeAsync(6_000); await answer(); }
    expect(noAnswer).toEqual([]);
    expect(sync.pending()).toBe(false);
  });

  // r293 B3: a linha travada não leva junto a mudança da outra — e a releitura é pedida ANTES de a outra sair
  it("linha sem resposta: a outra só sai depois do aviso e continua valendo", async () => {
    let liberar = () => {};
    const { sync, calls, answer, noAnswer } = setup({ onNoAnswer: () => new Promise<void>((ok) => { liberar = ok; }) });
    sync.request("a", 2, 1); sync.request("c", 3, 1); sync.flushAll();
    await vi.advanceTimersByTimeAsync(10_100);
    expect(noAnswer).toEqual(["a"]);
    expect(calls).toEqual([["a", 2]]);
    expect(sync.value("c")).toBe(3);
    liberar(); await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual([["a", 2], ["c", 3]]);
    await answer(); await answer();             // a resposta atrasada de "a" é ignorada
    expect(sync.pending()).toBe(false);
    expect(noAnswer).toEqual(["a"]);
  });

  it("teto total: com tudo travado, a espera acaba e todas as linhas são avisadas", async () => {
    const { sync, noAnswer } = setup({ ceilingMs: 15_000 });
    sync.request("a", 2, 1); sync.request("b", 2, 1); sync.request("c", 2, 1);
    let acabou = false; void sync.settle().then(() => { acabou = true; });
    await vi.advanceTimersByTimeAsync(14_900);
    expect(acabou).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(acabou).toBe(true);
    expect(sync.pending()).toBe(false);
    expect(noAnswer).toEqual(["a", "b", "c"]);
  });

  it("espera sem nada pendente termina na hora; com pendência, termina quando responde", async () => {
    const { sync, answer } = setup();
    let um = false; void sync.settle().then(() => { um = true; });
    await vi.advanceTimersByTimeAsync(0);
    expect(um).toBe(true);
    sync.request("a", 2, 1);
    let dois = false; void sync.settle().then(() => { dois = true; });
    await vi.advanceTimersByTimeAsync(0);
    expect(dois).toBe(false);
    await answer();
    expect(dois).toBe(true);
  });

  // r293 B4: Remover entra na mesma fila, com o mesmo prazo e o mesmo aviso
  it("remover sem resposta: libera em 10 s e avisa", async () => {
    const { sync, calls, noAnswer } = setup();
    sync.remove("a");
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual([["a", "remover"]]);
    expect(sync.removing("a")).toBe(true);
    expect(sync.value("a")).toBeNull();
    await vi.advanceTimersByTimeAsync(10_100);
    expect(sync.removing("a")).toBe(false);
    expect(noAnswer).toEqual(["a"]);
  });

  // ao fechar a tela não se espera resposta: a do caminho pode ser descartada num "voltar/avançar" e nunca chegar
  it("fechando a tela: o que falta vai todo de uma vez, inclusive o que mudou durante um envio", async () => {
    const { sync, calls, answer } = setup();
    sync.request("a", 2, 1); sync.request("b", 3, 1); sync.flushAll();
    sync.request("a", 4, 1);
    expect(calls).toEqual([["a", 2]]);
    sync.leave();
    expect(calls).toEqual([["a", 2], ["a", 4], ["b", 3]]);
    await answer(); await answer(); await answer();
    expect(sync.pending()).toBe(false);
    expect(calls).toHaveLength(3);
  });

  it("o que falta gravar é informado linha a linha (número pedido; remoção sem número)", () => {
    const { sync } = setup();
    sync.request("a", 4, 1); sync.remove("b");
    expect([...sync.wanted()]).toEqual([["a", 4], ["b", null]]);
  });
});

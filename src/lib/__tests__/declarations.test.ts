/**
 * "Quem declarou" nas declarações por ambiente (resíduo B-1 da revisão do #67; NF_EMITIDA_A_MAO.md §7), escrito ANTES do código:
 * um nome de verdade — pelo menos 3 letras, até 80 caracteres, sem controle/invisível e sem marcador.
 */
import { describe, expect, it } from "vitest";

const load = async () => (await import("../declarations").catch(() => ({}))) as { declarerProblem?: (v: string | undefined) => string | null };

describe("declarerProblem", () => {
  it("aceita nomes (com acento, parênteses, hífen)", async () => {
    const { declarerProblem } = await load();
    expect(typeof declarerProblem).toBe("function");
    for (const ok of ["Eduardo (dono)", "Ana", "José da Silva", "técnico do ensaio", "Maria-Clara"]) expect(declarerProblem!(ok), ok).toBeNull();
  });
  it("recusa ausente, curto, sem letras, marcador, controle, invisível e enorme — com a razão", async () => {
    const { declarerProblem } = await load();
    const cases: [string | undefined, RegExp][] = [
      [undefined, /ausente/], ["", /ausente/], ["   ", /ausente/], ["ab", /letras/], ["...", /letras/], ["000", /letras/],
      ["TODO", /marcador/], ["null", /marcador/], ["Undefined", /marcador/], ["n/a", /marcador/], ["[CONFIGURAR_NOME]", /marcador/], ["change-me", /marcador/],
      ["a\u0007bc", /controle|invisível/], ["​​Ana", /controle|invisível/], ["Ana\nBeto", /controle|invisível/], ["x".repeat(81), /80/],
    ];
    for (const [v, re] of cases) expect(declarerProblem!(v), JSON.stringify(v)).toMatch(re);
  });
  it("recusa aspas, barra invertida, $ e crase — o .env não devolve o nome igual (o Next expande $) e o registro não bateria", async () => {
    const { declarerProblem } = await load();
    for (const v of ['Eduardo "dono"', "Ana\\Beto", "Ana $HOME", "Ana `x`"]) expect(declarerProblem!(v), v).toMatch(/aspas|\.env/);
  });
  it("S-6 (revisão do #88): recusa letra invisível (U+3164), 'Seu Nome', 'admin', 'agente', 'Claude' e 'TODO: …'", async () => {
    const { declarerProblem } = await load();
    for (const v of ["ㅤㅤㅤ", "Anaㅤ", "Seu Nome", "seu nome", "admin", "Agente", "Claude", "TODO: preencher", "todo - nome"])
      expect(declarerProblem!(v), JSON.stringify(v)).not.toBeNull();
    for (const ok of ["Ana Clara", "Eduardo (dono)", "Maria Todorova"]) expect(declarerProblem!(ok), ok).toBeNull();
  });
});

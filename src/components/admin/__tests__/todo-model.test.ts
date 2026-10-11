import { describe, expect, it } from "vitest";
import { todoView, withoutStripDuplicates } from "../todo-model";

const b = (count: number, severity: "ok" | "atencao" | "acao" = "atencao") => ({ count, severity, hint: `${count} pendente(s)` });

describe("“Para fazer agora” (Visão geral)", () => {
  it("falha ao ler as pendências NUNCA vira “tudo em dia” — pagamento ou estorno a conferir não some por erro de leitura", () => {
    expect(todoView(null)).toEqual({ kind: "erro" });
  });

  it("leitura ok e nenhuma fila com pendência → em dia", () => {
    expect(todoView({})).toEqual({ kind: "em-dia" });
    expect(todoView({ "/admin/pedidos": b(0) })).toEqual({ kind: "em-dia" });
  });

  it("mostra as MESMAS contagens do menu, dinheiro primeiro, e ignora filas que não são da faixa", () => {
    const v = todoView({ "/admin/operacao": b(7), "/admin/atendimento": b(15, "acao"), "/admin/pedidos": b(2, "acao"), "/admin/outra": b(9) });
    expect(v.kind).toBe("itens");
    if (v.kind !== "itens") return;
    expect(v.items.map((i) => [i.href, i.count, i.severity])).toEqual([
      ["/admin/pedidos", 2, "acao"], ["/admin/atendimento", 15, "acao"], ["/admin/operacao", 7, "atencao"]]);
    expect(v.items[0].hint).toBe("2 pendente(s)");
  });
});

describe("“Outros pontos de atenção” sem repetir a faixa", () => {
  const rows = [{ key: "a_preparar", href: "/admin/operacao", count: 7 }, { key: "atrasados", href: "/admin/operacao?filtro=atrasados", count: 2 },
    { key: "orcamentos", href: "/admin/orcamentos", count: 5 }, { key: "atendimento", href: "/admin/atendimento", count: 15 }];
  const view = todoView({ "/admin/operacao": b(7), "/admin/atendimento": b(15, "acao"), "/admin/orcamentos": b(3) });

  it("esconde só o que a faixa MOSTRA com o mesmo destino e a mesma contagem", () => {
    expect(withoutStripDuplicates(view, rows).map((r) => r.key)).toEqual(["atrasados", "orcamentos"]);   // orçamentos: 5 ≠ 3 novos
  });
  it("faixa com erro ou sem a fila → nada é escondido", () => {
    expect(withoutStripDuplicates(todoView(null), rows)).toEqual(rows);
    expect(withoutStripDuplicates(todoView({ "/admin/atendimento": b(15) }), rows).map((r) => r.key)).toEqual(["a_preparar", "atrasados", "orcamentos"]);
  });
});

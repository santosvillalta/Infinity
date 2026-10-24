/**
 * Lote L3 (docs/03-funcionalidades/UIUX_L3_PAINEL_QUEBRADO.md): telas do painel que pareciam quebradas. Lê as telas (como os testes de
 * tela) e testa as duas funções puras de rótulo. Nada de ação, service ou dado muda — só a apresentação.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { importProblemText, orderHistoryLabel } from "@config/labels";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");

describe("Custos: o campo 'Novo custo' aparece inteiro", () => {
  const src = read("src/app/(admin)/admin/custos/page.tsx");
  it("a coluna tem largura mínima e o campo de valor também (não vira um quadradinho com 'R:')", () => {
    expect(src).toMatch(/<TD label="Novo custo" m="wide" className="[^"]*min-w-\[/);
    expect(src).toMatch(/grid-cols-\[minmax\(7rem,1fr\)_auto\]/);
    expect(src).not.toMatch(/max-w-\[16rem\]/);
  });
});

describe("Importação", () => {
  const lista = read("src/app/(admin)/admin/importacao/page.tsx");
  const det = read("src/app/(admin)/admin/importacao/[id]/page.tsx");
  it("lista: tabela do painel (vira cartão no celular), situação em selo e âmbar do tema", () => {
    expect(lista).toMatch(/<DataTable/);
    expect(lista).not.toMatch(/<table/);
    expect(lista).toMatch(/importStatusLabels/);
    expect(lista).not.toMatch(/text-amber-700/);
  });
  it("detalhe: tabelas do painel, situação da linha em selo, plurais certos e 'Desfazer' com cara de perigo", () => {
    expect(det).toMatch(/<DataTable/);
    expect(det).not.toMatch(/<table/);
    expect(det).toMatch(/importRowStatusLabels/);
    expect(det).not.toMatch(/item\(ns\)|pedido\(s\)/);
    expect(det).toMatch(/importProblemText\(/);
    expect(det).toMatch(/variant: "danger"[^\n]*>Desfazer esta importação|btnDanger[^\n]*>Desfazer esta importação/);
    expect(det).toMatch(/<ImpactPanel action="import.rollback" \/>/);                 // o painel de impacto continua
  });
});

describe("importProblemText: troca só os códigos, nunca a informação", () => {
  it("pending_confirmation, ambiguous e (NEEDS_REVIEW) viram texto simples", () => {
    expect(importProblemText('Alias existe, mas está "pending_confirmation" — precisa de confirmação humana. (NEEDS_REVIEW)'))
      .toBe("Alias existe, mas está aguardando sua confirmação — precisa de confirmação humana.");
    expect(importProblemText('Alias existe, mas está "ambiguous" — precisa de confirmação humana. (NEEDS_REVIEW)')).toContain("ambíguo");
    expect(importProblemText("Produto sem custo vigente em 2026-09-10 — lucro e margem ficarão indisponíveis (NEEDS_REVIEW).")).toBe("Produto sem custo vigente em 2026-09-10 — lucro e margem ficarão indisponíveis.");
  });
  it("o resto do texto passa igual; vazio continua vazio", () => {
    expect(importProblemText("Nenhum alias cadastrado para este identificador.")).toBe("Nenhum alias cadastrado para este identificador.");
    expect(importProblemText(null)).toBe("");
  });
});

describe("Integrações: 'Outras integrações' vira cartão no celular", () => {
  const src = read("src/app/(admin)/admin/integracoes/page.tsx");
  it("usa a tabela do painel, situação em selo e âmbar do tema", () => {
    expect(src).toMatch(/<DataTable/);
    expect(src).not.toMatch(/<table/);
    expect(src).toMatch(/Não configurada/);
    expect(src).not.toMatch(/text-amber-700/);
  });
});

describe("Pedido: histórico em português", () => {
  const src = read("src/app/(admin)/admin/pedidos/[id]/page.tsx");
  it("a tela usa orderHistoryLabel e a observação interna tem nome e altura de 3 linhas", () => {
    expect(src).toMatch(/orderHistoryLabel\(h\.action\)/);
    expect(src).not.toMatch(/— \{h\.action\}/);
    expect(src).toMatch(/<textarea name="note"[^>]*aria-label="Observação interna"/);
    expect(src).toMatch(/<textarea name="note"[^>]*sm:h-auto/);
  });
  it("PR de integração #130: o código sem tradução (ex.: payment.exception.acknowledged.paid_on_cancelled_order) quebra em qualquer ponto — sem rolagem lateral no celular", () => {
    expect(src).toMatch(/<span className="min-w-0 \[overflow-wrap:anywhere\]">\{orderHistoryLabel\(h\.action\)\}<\/span>/);
  });
  it("códigos de significado claro viram frase", () => {
    expect(orderHistoryLabel("order.placed")).toBe("Pedido criado");
    expect(orderHistoryLabel("order.status.delivered")).toBe("Situação: Entregue");
    expect(orderHistoryLabel("order.status.paid")).toBe("Situação: Pago");
    expect(orderHistoryLabel("shipment.created")).toBe("Envio registrado");
    expect(orderHistoryLabel("refund.succeeded")).toBe("Estorno concluído");
    expect(orderHistoryLabel("email.sent.payment_approved")).toBe("E-mail enviado ao cliente: pagamento aprovado");
    expect(orderHistoryLabel("email.sent.algo_novo")).toBe("E-mail enviado ao cliente");
  });
  it("código sem tradução segura continua aparecendo como código (nada de frase inventada — R-101)", () => {
    for (const c of ["checkout_session.cancel_followed", "payment.exception.verified", "refund.reconcile.checked", "x.y"]) expect(orderHistoryLabel(c)).toBe(c);
  });
});

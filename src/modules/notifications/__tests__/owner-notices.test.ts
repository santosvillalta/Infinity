/**
 * Aviso de venda / de novo pedido de orçamento para o DONO — partes PURAS (docs/03-funcionalidades/AVISO_DE_VENDA.md §1):
 * assunto com e sem prazo, itens com foto (e sem foto), opção, quantidade, preços, total, frete, só cidade/UF, link do painel;
 * resumo do orçamento sem texto livre do cliente.
 */
import { describe, expect, it } from "vitest";
import { quoteRequestNoticeEmail, saleNoticeEmail, type SaleView } from "../owner-notices";

const sale: SaleView = {
  number: "1234", deadline: new Date("2026-10-17T15:00:00Z"), totalCents: 22_450, shipping: "PAC (Correios)", city: "São Paulo", uf: "SP",
  adminUrl: "https://loja.exemplo.com/admin/pedidos/0f8fad5b-d9cb-469f-a165-70867728950e",
  items: [
    { name: "Pixel LED P3.9 outdoor", option: "100 unidades", quantity: 2, unitPriceCents: 9_975, totalCents: 19_950, photoUrl: "https://loja.exemplo.com/uploads/p39.jpg" },
    { name: "Fonte <5V> 40A", option: null, quantity: 1, unitPriceCents: 2_500, totalCents: 2_500, photoUrl: null },
  ],
};

describe("aviso de venda", () => {
  it("assunto: número e prazo de despacho (DD/MM, horário de Brasília); sem prazo → só 'prepare o pacote'", () => {
    expect(saleNoticeEmail(sale).subject).toBe("Nova venda nº 1234 — prepare o pacote e despache até 17/10");
    expect(saleNoticeEmail({ ...sale, deadline: new Date("2026-10-18T02:30:00Z") }).subject).toBe("Nova venda nº 1234 — prepare o pacote e despache até 17/10");   // 23:30 de 17/10 em Brasília
    expect(saleNoticeEmail({ ...sale, deadline: null }).subject).toBe("Nova venda nº 1234 — prepare o pacote");
  });
  it("itens com foto, opção, quantidade, preço unitário e total; total do pedido; frete; destino só cidade/UF; botão do painel", () => {
    const m = saleNoticeEmail(sale);
    for (const t of ["Pixel LED P3.9 outdoor", "100 unidades", "2 ×", "R$ 99,75", "R$ 199,50", "R$ 224,50", "PAC (Correios)", "São Paulo/SP", "Ver pedido no painel", sale.adminUrl])
      expect(m.text, t).toContain(t);
    expect(m.html).toContain('src="https://loja.exemplo.com/uploads/p39.jpg"');
    expect(m.html).toContain(`href="${sale.adminUrl}"`);
    expect(m.html).toMatch(/sem foto/i);                                          // item sem foto: quadro "sem foto", nunca imagem quebrada
  });
  it("texto do produto é escapado no HTML", () => {
    const m = saleNoticeEmail(sale);
    expect(m.html).not.toContain("<5V>");
    expect(m.html).toContain("&lt;5V&gt;");
  });
});

describe("aviso de novo pedido de orçamento / manutenção", () => {
  it("orçamento: assunto, itens do catálogo com quantidade; item descrito pelo cliente sem o texto; botão do painel", () => {
    const m = quoteRequestNoticeEmail({ kind: "products", number: "77", adminUrl: "https://loja.exemplo.com/admin/orcamentos/x",
      items: [{ name: "Pixel LED P3.9 outdoor (100 unidades)", quantity: 3 }, { name: null, quantity: 2 }], issueGroups: [], photos: 0 });
    expect(m.subject).toBe("Novo pedido de orçamento nº 77");
    expect(m.text).toContain("3 × Pixel LED P3.9 outdoor (100 unidades)");
    expect(m.text).toContain("2 × item descrito pelo cliente");
    expect(m.text).toContain("Ver no painel");
    expect(m.html).toContain('href="https://loja.exemplo.com/admin/orcamentos/x"');
  });
  it("manutenção: assunto próprio, grupos de defeito e quantas fotos", () => {
    const m = quoteRequestNoticeEmail({ kind: "maintenance", number: "78", adminUrl: "https://loja.exemplo.com/admin/orcamentos/y", items: [], issueGroups: ["Imagem", "Energia"], photos: 3 });
    expect(m.subject).toBe("Novo pedido de manutenção nº 78");
    expect(m.text).toContain("Imagem, Energia");
    expect(m.text).toContain("3 fotos");
    const none = quoteRequestNoticeEmail({ kind: "maintenance", number: "79", adminUrl: "https://loja.exemplo.com/admin/orcamentos/z", items: [], issueGroups: ["Imagem"], photos: 0 });
    expect(none.text).toContain("sem fotos");
    expect(none.text).not.toContain("0 fotos");
  });
});

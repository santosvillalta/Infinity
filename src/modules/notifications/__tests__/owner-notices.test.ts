/**
 * Aviso de venda / de novo pedido de orçamento para o DONO — partes PURAS (docs/03-funcionalidades/AVISO_DE_VENDA.md §1 e §10):
 * assunto com e sem prazo, itens com foto (e sem foto), opção, quantidade, preços, total, frete, só cidade/UF, link do painel;
 * resumo do orçamento sem texto livre do cliente. No layout ÚNICO do #68 (blocos, sem HTML cru) e com os textos explicativos:
 * o que aconteceu, o que fazer agora, de onde vem o prazo, por que não vêm os dados do cliente e onde ver. Sem contatos de Empresa.
 */
import { describe, expect, it } from "vitest";
import { env } from "@config/env";
import { buildBrand, withoutContacts } from "../email-layout";
import { quoteRequestNoticeEmail, saleNoticeEmail, type SaleView } from "../owner-notices";

const SITE = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
const brand = withoutContacts(buildBrand({ name: "Infinity Technology", whatsappUrl: "https://wa.me/5511999990000", whatsappDigits: "11999990000", email: "contato@loja.exemplo.com" }, SITE));

const sale: SaleView = {
  number: "1234", deadline: new Date("2026-10-17T15:00:00Z"), totalCents: 22_450, shipping: "PAC (Correios)", city: "São Paulo", uf: "SP",
  adminUrl: `${SITE}/admin/pedidos/0f8fad5b-d9cb-469f-a165-70867728950e`,
  items: [
    { name: "Pixel LED P3.9 outdoor", option: "100 unidades", quantity: 2, unitPriceCents: 9_975, totalCents: 19_950, photoUrl: `${SITE}/uploads/p39.jpg` },
    { name: "Fonte <5V> 40A", option: null, quantity: 1, unitPriceCents: 2_500, totalCents: 2_500, photoUrl: null },
  ],
};
const links = (html: string) => [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((m) => m[1]!);

describe("aviso de venda", () => {
  it("assunto: número e prazo de despacho (DD/MM, horário de Brasília); sem prazo → só 'prepare o pacote'", () => {
    expect(saleNoticeEmail(sale, brand).subject).toBe("Nova venda nº 1234 — prepare o pacote e despache até 17/10");
    expect(saleNoticeEmail({ ...sale, deadline: new Date("2026-10-18T02:30:00Z") }, brand).subject).toBe("Nova venda nº 1234 — prepare o pacote e despache até 17/10");   // 23:30 de 17/10 em Brasília
    expect(saleNoticeEmail({ ...sale, deadline: null }, brand).subject).toBe("Nova venda nº 1234 — prepare o pacote");
  });
  it("itens com foto, opção, quantidade, preço unitário e total; total do pedido; frete; destino só cidade/UF; botão do painel", () => {
    const m = saleNoticeEmail(sale, brand);
    for (const t of ["Pixel LED P3.9 outdoor", "100 unidades", "2× Pixel LED P3.9 outdoor (100 unidades) — R$ 99,75 cada — R$ 199,50", "Total do pedido: R$ 224,50", "Frete: PAC (Correios)", "Destino: São Paulo/SP (endereço completo no painel)", "Ver pedido no painel", sale.adminUrl])
      expect(m.text, t).toContain(t);
    expect(m.html).toContain(`src="${SITE}/uploads/p39.jpg"`);
    expect(links(m.html)).toContain(sale.adminUrl);
    expect(m.html).toMatch(/sem foto/i);                                          // item sem foto: quadro "sem foto", nunca imagem quebrada
  });
  it("texto do produto é escapado no HTML (pelo layout, sem escapeHtml à mão)", () => {
    const m = saleNoticeEmail(sale, brand);
    expect(m.html).not.toContain("<5V>");
    expect(m.html).toContain("&lt;5V&gt;");
  });
  it("textos explicativos: o que aconteceu, o que fazer agora, de onde vem o prazo, por que não vêm os dados do cliente, onde ver", () => {
    const m = saleNoticeEmail(sale, brand);
    for (const t of ["Pagamento confirmado. Prepare o pacote e despache até 17/10.", "O que fazer agora:", "registre o envio no painel", "O cliente só recebe o aviso de envio quando o pedido for marcado como enviado",
      "De onde vem o prazo:", "prazo de despacho do produto (ou o padrão da loja)", "dias úteis a partir do pagamento",
      "Por que o cliente não aparece aqui?", "nome, endereço e contato do cliente ficam no pedido, no painel"]) expect(m.text, t).toContain(t);
    // sem prazo configurado: a frase do prazo some (nenhum número inventado)
    const sem = saleNoticeEmail({ ...sale, deadline: null }, brand);
    expect(sem.text).toContain("Pagamento confirmado. Prepare o pacote para o envio.");
    expect(sem.text).not.toMatch(/De onde vem o prazo|despache até/);
  });
  it("layout único do #68 e sem os contatos de Empresa no rodapé; nada de HTML cru nem link de fora do site", () => {
    const m = saleNoticeEmail(sale, brand);
    expect(m.html).toContain("#ff4a5a");                                          // a marca (barra de cores do layout)
    expect(m.html + m.text).not.toMatch(/wa\.me|mailto:|WhatsApp:|E-mail:/);
    expect(m.text).toContain("Infinity Technology — aviso automático de venda para a loja. Dados do cliente ficam no painel.");
    for (const l of links(m.html)) expect(l.startsWith(SITE), l).toBe(true);
  });
  it("sem a marca informada, o aviso sai igualmente sem contatos (padrão seguro)", () => {
    const m = saleNoticeEmail(sale);
    expect(m.html + m.text).not.toMatch(/wa\.me|mailto:|WhatsApp:/);
    expect(m.html).toContain("#ff4a5a");
  });
});

describe("aviso de novo pedido de orçamento / manutenção", () => {
  const quoteUrl = `${SITE}/admin/orcamentos/x`;
  it("orçamento: assunto, itens do catálogo com quantidade; item descrito pelo cliente sem o texto; botão do painel", () => {
    const m = quoteRequestNoticeEmail({ kind: "products", number: "77", adminUrl: quoteUrl,
      items: [{ name: "Pixel LED P3.9 outdoor (100 unidades)", quantity: 3 }, { name: null, quantity: 2 }], issueGroups: [], photos: 0 }, brand);
    expect(m.subject).toBe("Novo pedido de orçamento nº 77");
    expect(m.text).toContain("3× Pixel LED P3.9 outdoor (100 unidades)");
    expect(m.text).toContain("2× item descrito pelo cliente");
    expect(m.text).toContain("Ver no painel");
    expect(links(m.html)).toContain(quoteUrl);
  });
  it("manutenção: assunto próprio, grupos de defeito e quantas fotos", () => {
    const m = quoteRequestNoticeEmail({ kind: "maintenance", number: "78", adminUrl: `${SITE}/admin/orcamentos/y`, items: [], issueGroups: ["Imagem", "Energia"], photos: 3 }, brand);
    expect(m.subject).toBe("Novo pedido de manutenção nº 78");
    expect(m.text).toContain("Imagem, Energia");
    expect(m.text).toContain("3 fotos");
    const none = quoteRequestNoticeEmail({ kind: "maintenance", number: "79", adminUrl: `${SITE}/admin/orcamentos/z`, items: [], issueGroups: ["Imagem"], photos: 0 }, brand);
    expect(none.text).toContain("sem fotos");
    expect(none.text).not.toContain("0 fotos");
  });
  it("textos explicativos: o que aconteceu, o que fazer agora e por que o contato do cliente não vem; sem contatos de Empresa; texto livre nunca", () => {
    const m = quoteRequestNoticeEmail({ kind: "products", number: "77", adminUrl: quoteUrl, items: [{ name: null, quantity: 2 }], issueGroups: [], photos: 0 }, brand);
    for (const t of ["Um cliente pediu um orçamento pelo site.", "O que fazer agora:", "abra o pedido no painel", "Por que o cliente não aparece aqui?", "nome, e-mail, telefone e a mensagem do cliente ficam no pedido, no painel"]) expect(m.text, t).toContain(t);
    expect(m.html + m.text).not.toMatch(/wa\.me|mailto:|WhatsApp:|E-mail:/);
    const man = quoteRequestNoticeEmail({ kind: "maintenance", number: "78", adminUrl: quoteUrl, items: [], issueGroups: [], photos: 1 }, brand);
    expect(man.text).toContain("Um cliente pediu uma manutenção pelo site.");
    expect(man.text).toContain("1 foto");
  });
});

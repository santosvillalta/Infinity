/**
 * Logo do WhatsApp nos ícones que levam ao WhatsApp (pedido do dono, 07/12/2026; PR #242, docs/03-funcionalidades/COMPRA_EM_QUANTIDADE.md).
 * Um componente só (`WhatsAppIcon`, SVG inline, sem dependência nova nem arquivo baixado). Onde o link NÃO vai para o WhatsApp
 * (ajuda interna "Tire sua dúvida sobre este produto", página de contato) o ícone de balão genérico continua.
 */
import { existsSync, readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { WhatsAppIcon } from "../whatsapp-icon";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");

describe("WhatsAppIcon", () => {
  const html = renderToStaticMarkup(createElement(WhatsAppIcon, { className: "h-4 w-4" }));
  it("é um SVG inline decorativo: escondido do leitor de tela, sem foco, cor herdada (branco no verde, verde no claro)", () => {
    expect(html).toMatch(/^<svg\b/);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('focusable="false"');
    expect(html).toContain('viewBox="0 0 24 24"');
    expect(html).toContain('fill="currentColor"');
    expect(html).toContain('class="h-4 w-4"');
    expect(html).not.toMatch(/<title|<image|href=|xlink/);                                  // nada externo, nada que o leitor de tela leia
  });
  it("desenha o logo (balão com o fone) em um único traço, sem texto", () => {
    expect((html.match(/<path\b/g) ?? []).length).toBe(1);
    const d = html.match(/ d="([^"]+)"/)?.[1] ?? "";
    expect(d.length).toBeGreaterThan(500);
  });
});

/** Lugares em que o link abre o WhatsApp: o ícone é o logo e o balão genérico não sobra. */
const SO_WHATSAPP = [
  "src/components/store/whatsapp-fab.tsx",
  "src/components/store/bulk-buy-notice.tsx",
  "src/components/store/whatsapp-choice.tsx",
  "src/components/store/payment-box.tsx",
  "src/components/store/checkout-pro-box.tsx",
  "src/components/store/pickup-express/pickup-express-card.tsx",
  "src/components/store/quote/quote-request-wizard.tsx",
  "src/components/store/account/after-sales-ui.tsx",
  "src/components/store/checkout/checkout-flow.tsx",
  "src/components/store/site-header.tsx",
  "src/app/(storefront)/manutencao/page.tsx",
  "src/app/(storefront)/manutencao/trabalhos/[slug]/page.tsx",
  "src/app/(storefront)/minha-conta/page.tsx",
  "src/app/(storefront)/entrar/page.tsx",
  "src/app/(storefront)/institucional/[slug]/page.tsx",
];

describe("ícones que levam ao WhatsApp usam o logo", () => {
  it.each(SO_WHATSAPP)("%s", (f) => {
    expect(existsSync(f), f).toBe(true);
    const s = read(f);
    expect(s, "importa o componente único").toMatch(/import \{ WhatsAppIcon \} from "[^"]*whatsapp-icon"/);
    expect(s, "usa o logo").toMatch(/<WhatsAppIcon\b/);
    expect(s, "sem o balão genérico no lugar do logo").not.toMatch(/<MessageCircle\b/);
    expect(s, "sem import sobrando").not.toMatch(/\bMessageCircle\b/);
    for (const m of s.matchAll(/<WhatsAppIcon\b[^>]*>/g)) expect(m[0], m[0]).toMatch(/aria-hidden|className/);   // o componente já esconde do leitor de tela
  });

  it("o botão flutuante continua redondo, verde e com o nome 'Falar no WhatsApp' (o logo é só o desenho)", () => {
    const fab = read("src/components/store/whatsapp-fab.tsx");
    expect(fab).toMatch(/aria-label="Falar no WhatsApp"/);
    expect(fab).toMatch(/<WhatsAppIcon className="h-7 w-7"/);
    expect(fab).toMatch(/\bh-14 w-14\b/);
  });

  it("início: botões 'Falar no WhatsApp' e 'WhatsApp em breve' usam o logo; o ladrilho 'Falar com o atendimento' (canal que pode não ser WhatsApp) mantém o balão", () => {
    const s = read("src/app/(storefront)/page.tsx");
    expect((s.match(/<WhatsAppIcon\b/g) ?? []).length).toBe(2);
    expect(s).toMatch(/icon: MessageCircle, title: "Falar com o atendimento"/);
  });

  it("produto: só o atalho 'WhatsApp' (quando há número) usa o logo; 'Tire sua dúvida sobre este produto' é suporte interno e mantém o balão", () => {
    const v = read("src/components/store/product/product-view.tsx");
    expect(v).toMatch(/<MessageCircle className="st-brand-icon h-5 w-5" aria-hidden \/>Tire sua dúvida sobre este produto/);
    expect(v).toMatch(/whatsappUrl \? <WhatsAppIcon\b/);
    const p = read("src/components/store/product/purchase-panel.tsx");
    expect(p).toMatch(/<MessageCircle className="st-brand-icon h-5 w-5" aria-hidden \/>Tire sua dúvida sobre este produto/);
    expect(p).toMatch(/<WhatsAppIcon className="h-4 w-4" \/><span className="st-link py-0.5">Tirar dúvida no WhatsApp/);
  });

  it("orçamento: os três links do WhatsApp usam o logo; o link \"Falar com a equipe\" (página de contato, sem número) mantém o balão", () => {
    const o = read("src/app/(storefront)/orcamento/page.tsx");
    expect((o.match(/<WhatsAppIcon\b/g) ?? []).length).toBe(3);
    expect(o).toContain('<MessageCircle className="h-4 w-4" aria-hidden />Dúvidas? <span className="font-medium text-st-ink">Falar com a equipe');
  });

  it("contato (institucional/contato) e 404 NÃO são WhatsApp: continuam como estavam", () => {
    expect(read("src/app/not-found.tsx")).not.toMatch(/WhatsAppIcon/);
    expect(read("src/components/store/account/expired-link-notice.tsx")).not.toMatch(/WhatsAppIcon/);
  });

  it("sem dependência nova: o logo é um SVG do próprio repositório", () => {
    const pkg = read("package.json");
    expect(pkg).not.toMatch(/react-icons|simple-icons|fontawesome|@icons-pack|react-whatsapp/i);
    expect(read("src/components/store/whatsapp-icon.tsx")).not.toMatch(/^import .* from "(?!react)/m);
  });
});

/**
 * Aviso de COMPRA EM QUANTIDADE (docs/03-funcionalidades/COMPRA_EM_QUANTIDADE.md; pedido do dono, 06/12/2026): balão do botão do WhatsApp,
 * cartão do produto e do carrinho e faixa do rodapé. Regra do Merchant Center ("Deturpação"): só convida a NEGOCIAR — nada de desconto,
 * percentual, preço, frete grátis nem quantidade mínima. Tudo visível sem hover. Número e link do WhatsApp são os da loja (sem duplicar).
 */
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ path: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => h.path }));

import { BULK_PURCHASE, bulkMessage, bulkWhatsappHref } from "@config/bulk-purchase";
import { BulkBuyNotice } from "../bulk-buy-notice";
import { WhatsAppFab, noteHiddenOn } from "../whatsapp-fab";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const WA = "https://wa.me/5511900000000";
const text = (html: string) => decodeURIComponent(html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&")).replace(/\s+/g, " ");
const fab = (path: string, bulkHref: string | undefined = bulkWhatsappHref(WA)) => { h.path = path; return renderToStaticMarkup(createElement(WhatsAppFab, { href: WA, bulkHref })); };

describe("textos e mensagem (config/bulk-purchase.ts)", () => {
  it("só convida a negociar: sem desconto, percentual, preço, frete grátis, quantidade mínima, prazo ou promoção", () => {
    const all = JSON.stringify(BULK_PURCHASE);
    expect(all).toMatch(/negoci/i);
    expect(all).not.toMatch(/desconto|\d+ ?%|pre[çc]o|R\$|gr[aá]tis|frete|m[ií]nim|a partir de|\d+ (un|pe[çc]as)|prazo|promo|oferta|melhor|barat/i);
    expect(bulkMessage()).not.toMatch(/desconto|\d+ ?%|gr[aá]tis|frete|m[ií]nim|pre[çc]o/i);
  });
  it("a mensagem pronta: com o nome do produto na página dele; sem nome, vale para o site todo", () => {
    expect(bulkMessage("Pixel LED P3.9 Outdoor")).toBe("Olá! Quero comprar em quantidade o produto Pixel LED P3.9 Outdoor.");
    expect(bulkMessage()).toBe("Olá! Quero comprar em quantidade e negociar.");
    expect(bulkMessage("   ")).toBe(bulkMessage());
    expect(bulkMessage("Kit  receiving\n card")).toBe("Olá! Quero comprar em quantidade o produto Kit receiving card.");   // espaços e quebras viram um espaço só
    expect(bulkMessage("X".repeat(500)).length).toBeLessThan(200);                                                   // nome enorme não vira mensagem enorme
  });
  it("r242 M1: corte em 120 por CARACTERE (nunca no meio de um emoji) e surrogate solto não derruba a página (encodeURIComponent não lança)", () => {
    for (const pad of [118, 119, 120]) {
      const name = `${"a".repeat(pad)}😀${"b".repeat(30)}`;                          // o emoji cai antes, em cima e depois do limite
      const href = bulkWhatsappHref(WA, name);
      expect(() => decodeURIComponent(href.split("?text=")[1])).not.toThrow();
      const msg = decodeURIComponent(href.split("?text=")[1]);
      expect(Array.from(msg.replace("Olá! Quero comprar em quantidade o produto ", "").replace(/\.$/, "")).length).toBeLessThanOrEqual(120);
      expect(msg).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);   // nenhuma metade de par sobra
    }
    expect(() => bulkWhatsappHref(WA, "Pixel \uD83D solto")).not.toThrow();           // metade de par vinda do cadastro
    expect(() => bulkWhatsappHref(WA, "solto \uDE00 aqui")).not.toThrow();
  });
  it("o link usa o número da loja e codifica a mensagem (acento, & e espaço não quebram o link)", () => {
    const href = bulkWhatsappHref(WA, "Fonte 5V & 40A");
    expect(href.startsWith(`${WA}?text=`)).toBe(true);
    expect(href).not.toMatch(/ |&A/);
    expect(decodeURIComponent(href.split("?text=")[1])).toBe("Olá! Quero comprar em quantidade o produto Fonte 5V & 40A.");
  });
});

describe("cartão (produto e carrinho)", () => {
  it("com WhatsApp: título, frase, botão com a mensagem do produto e o 'ou peça um orçamento' do link antigo", () => {
    const html = renderToStaticMarkup(createElement(BulkBuyNotice, { variant: "card", whatsappUrl: WA, productName: "Pixel LED P3.9", quoteHref: "/orcamento?produto=abc" }));
    expect(text(html)).toContain("Vai comprar em quantidade? Fale com a gente no WhatsApp e negocie.");
    expect(html).toContain(`href="${WA}?text=${encodeURIComponent("Olá! Quero comprar em quantidade o produto Pixel LED P3.9.")}"`);
    expect(html).toMatch(/target="_blank" rel="noopener noreferrer"/);
    expect(text(html)).toContain("Negociar no WhatsApp");
    expect(html).toContain('href="/orcamento?produto=abc"');
    expect(text(html)).toContain("ou peça um orçamento");
  });
  it("sem WhatsApp configurado: o caminho é o orçamento (nada inventado, nenhum link wa.me)", () => {
    const html = renderToStaticMarkup(createElement(BulkBuyNotice, { variant: "card", whatsappUrl: null }));
    expect(html).not.toContain("wa.me");
    expect(text(html)).toContain("Peça um orçamento e negocie.");
    expect(html).toContain('href="/orcamento"');
    expect(text(html)).not.toContain("ou peça um orçamento");
  });
  it("no carrinho, sem produto: mensagem genérica", () => {
    const html = renderToStaticMarkup(createElement(BulkBuyNotice, { variant: "card", whatsappUrl: WA }));
    expect(decodeURIComponent(html)).toContain("Olá! Quero comprar em quantidade e negociar.");
  });
  it("não depende de hover, e o botão tem 44 px de altura e contraste (branco sobre #0d7f3f ≥ 4,5:1)", () => {
    const html = renderToStaticMarkup(createElement(BulkBuyNotice, { variant: "card", whatsappUrl: WA }));
    expect(html).not.toMatch(/group-hover|hover:(block|flex|visible|opacity-100)|class="[^"]*\bhidden\b/);   // (aria-hidden dos ícones não conta)
    expect(html).toMatch(/min-h-11/);
    const lum = (hex: string) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    for (const verde of ["#0d7f3f", "#0b6d36"]) expect((1.05) / (lum(verde) + 0.05)).toBeGreaterThanOrEqual(4.5);
    expect(html).toContain("bg-[#0d7f3f]");
  });
});

describe("r242 B2: regiões", () => {
  it("CI do #242: nenhum rótulo acessível do aviso contém a palavra 'quantidade' — o campo \"Quantidade\" do produto (getByLabel('Quantidade') dos e2e antigos) continua único", () => {
    h.path = "/";
    const todos = [
      renderToStaticMarkup(createElement(BulkBuyNotice, { variant: "card", whatsappUrl: WA })), renderToStaticMarkup(createElement(BulkBuyNotice, { variant: "strip", whatsappUrl: WA })),
      renderToStaticMarkup(createElement(WhatsAppFab, { href: WA, bulkHref: bulkWhatsappHref(WA) })),
    ].join("\n");
    const rotulos = [...todos.matchAll(/aria-(?:label|labelledby)="([^"]+)"/g)].map((m) => m[1]);
    expect(rotulos.length).toBeGreaterThanOrEqual(5);
    for (const r of rotulos) expect(r, r).not.toMatch(/quantidade/i);
    for (const f of ["src/components/store/bulk-buy-notice.tsx", "src/components/store/whatsapp-fab.tsx"]) expect(read(f)).not.toMatch(/aria-(label|labelledby)="[^"]*quantidade/i);
  });
  it("r242 B2: as três regiões da página têm nomes DIFERENTES (leitor de tela não lista três iguais)", () => {
    const rotulo = (h: string) => h.match(/aria-label="([^"]+)"/)![1];
    const card = rotulo(renderToStaticMarkup(createElement(BulkBuyNotice, { variant: "card", whatsappUrl: WA })));
    const faixa = rotulo(renderToStaticMarkup(createElement(BulkBuyNotice, { variant: "strip", whatsappUrl: WA })));
    h.path = "/";
    const balao = rotulo(renderToStaticMarkup(createElement(WhatsAppFab, { href: WA, bulkHref: bulkWhatsappHref(WA) })).replace(/^[\s\S]*?(<aside[\s\S]*)$/, "$1"));
    expect(new Set([card, faixa, balao]).size).toBe(3);
  });
});

describe("faixa do rodapé", () => {
  it("título, frase e botão; com a mensagem genérica", () => {
    const html = renderToStaticMarkup(createElement(BulkBuyNotice, { variant: "strip", whatsappUrl: WA }));
    expect(text(html)).toContain("Vai comprar em quantidade? Fale com a gente no WhatsApp e negocie.");
    expect(decodeURIComponent(html)).toContain("Olá! Quero comprar em quantidade e negociar.");
    expect(html).toContain('data-testid="aviso-quantidade-rodape"');
  });
});

describe("balão do botão flutuante", () => {
  it("aparece já na primeira resposta do servidor (sem JavaScript e sem hover), com a mensagem pronta", () => {
    const html = fab("/");
    expect(text(html)).toContain("Vai comprar em quantidade? Fale com a gente e negocie.");
    expect(html).toContain('data-testid="balao-quantidade"');
    expect(decodeURIComponent(html)).toContain("Olá! Quero comprar em quantidade e negociar.");
    expect(html).not.toMatch(/group-hover|hover:(block|flex|visible|opacity-100)/);
  });
  it("o botão redondo continua o mesmo (L1): mesmo nome, 56 px, verde, e abre a conversa SEM texto", () => {
    const html = fab("/c");
    expect(html).toMatch(/<a href="https:\/\/wa\.me\/5511900000000" target="_blank" rel="noopener noreferrer" aria-label="Falar no WhatsApp"[^>]*class="st-wa fixed bottom-5 right-5 [^"]*h-14 w-14[^"]*rounded-full bg-\[#0d7f3f\]/);
  });
  it("dá para fechar (botão com nome e alvo ≥ 24 px) e a escolha fica só nesta visita (sessionStorage)", () => {
    const html = fab("/");
    expect(html).toContain('aria-label="Fechar o aviso de compra em grande volume"');
    expect(html).toMatch(/h-6 w-6/);
    const src = read("src/components/store/whatsapp-fab.tsx");
    expect(src).toMatch(/sessionStorage\.setItem\(NOTE_STORAGE_KEY, "closed"\)/);
    expect(src).not.toMatch(/localStorage|document\.cookie/);                         // nada que dure além da visita e nenhum cookie novo (LGPD)
  });
  it("Arq 48: na página do produto o balão NÃO abre em tela nenhuma (o cartão já está junto do botão de comprar), mas o botão redondo continua; no catálogo e no resto aparece igual", () => {
    for (const p of ["/p/pixel-led-p3-9-outdoor", "/p", "/p/modulo-led-p2-9"]) {
      const html = fab(p);
      expect(html, p).not.toContain("balao-quantidade");
      expect(html, p).not.toContain("st-wa-note");
      expect(html, p).not.toContain("Fechar o aviso de compra em grande volume");
      expect(html, p).toContain('aria-label="Falar no WhatsApp"');                    // o botão flutuante continua
      expect(html, p).toMatch(/\bst-wa\b/);
    }
    for (const p of ["/", "/c", "/c/pixels-lampadas", "/buscar", "/institucional/sobre"]) {
      expect(fab(p), p).toContain('data-testid="balao-quantidade"');                 // nas outras páginas nada muda
      expect(fab(p), p).not.toMatch(/max-lg:hidden/);
    }
  });
  it("Arq 48: a regra por rota é UMA só (`noteHiddenOn`, no componente do botão) e só casa /p e /p/...; /pedido, /produtos etc. não", () => {
    expect(noteHiddenOn("/p")).toBe(true);
    expect(noteHiddenOn("/p/x")).toBe(true);
    for (const p of ["/", "/c", "/pedido/123", "/produtos", "/pagamento", null]) expect(noteHiddenOn(p), String(p)).toBe(false);
    expect(fab("/pedido/abc")).toContain("balao-quantidade");
    const src = read("src/components/store/whatsapp-fab.tsx");
    expect(src.match(/noteHiddenOn\(/g)?.length).toBe(1);                              // usada num ponto só: sem regra duplicada
    expect(src).not.toMatch(/noteHiddenOnPhoneOn|max-lg:hidden/);
  });
  it("onde o botão não existe (carrinho, checkout, orçamento, manutenção, contato) o balão também não", () => {
    for (const p of ["/carrinho", "/checkout", "/orcamento", "/manutencao", "/institucional/contato"]) expect(fab(p)).toBe("");
  });
  it("sem o link de quantidade o botão fica como antes (sem balão)", () => {
    h.path = "/";
    const html = renderToStaticMarkup(createElement(WhatsAppFab, { href: WA }));
    expect(html).not.toContain("balao-quantidade");
    expect(html).toContain('aria-label="Falar no WhatsApp"');
  });
  it("sobe junto com o botão: as mesmas regras de empilhamento (barra de compra e faixa de estatística) valem para o balão", () => {
    const css = read("src/app/globals.css");
    expect(css).toMatch(/\.store:has\(\.st-buybar\) \.st-wa-note \{ bottom: calc\(var\(--st-buybar-h, 5\.75rem\) \+ env\(safe-area-inset-bottom\)\)/);
    expect(css).toMatch(/\.store:has\(\.st-stats\) \.st-wa-note \{ bottom: calc\(var\(--st-stats-h, [0-9.]+rem\) \+ [0-9.]+rem\)/);
    expect(css).toMatch(/\.store:has\(\.st-buybar\):has\(\.st-stats\) \.st-wa-note \{ bottom: calc\(var\(--st-buybar-h, 5\.75rem\) \+ var\(--st-stats-h, [0-9.]+rem\) \+ [0-9.]+rem\)/);
  });
});

describe("onde o aviso entra (só leitura do código)", () => {
  it("rodapé completo de toda a loja, ANTES do bloco principal; o rodapé mínimo do checkout não ganha a faixa; o botão recebe o link de quantidade", () => {
    const layout = read("src/app/(storefront)/layout.tsx");
    const minimo = layout.slice(layout.indexOf("<FocusAware"), layout.indexOf('<footer className="mt-16'));
    expect(minimo).not.toContain("BulkBuyNotice");
    expect(layout).toMatch(/<BulkBuyNotice variant="strip" whatsappUrl=\{contact\.whatsappUrl\} \/>\s*<div className="st-footer-main /);
    expect(layout).toMatch(/<WhatsAppFab href=\{contact\.whatsappUrl\} bulkHref=\{bulkWhatsappHref\(contact\.whatsappUrl\)\} \/>/);
  });
  it("página do produto: cartão com o nome do produto, perto da quantidade e do botão comprar (depois da mensagem do carrinho, antes do frete); o link antigo virou parte do cartão", () => {
    const panel = read("src/components/store/product/purchase-panel.tsx");
    expect(panel).toMatch(/<BulkBuyNotice variant="card" whatsappUrl=\{whatsappUrl\} productName=\{productName\}/);
    expect(panel.indexOf("<BulkBuyNotice")).toBeGreaterThan(panel.indexOf("data-testid=\"adicionar-carrinho\""));
    expect(panel.indexOf("<BulkBuyNotice")).toBeLessThan(panel.indexOf("<ShippingEstimator"));
    expect(panel).not.toMatch(/<span[^>]*>Comprar em quantidade\? Peça um orçamento<\/span>/);   // o texto do link antigo saiu do painel de compra
  });
  it("carrinho: na coluna dos itens, FORA do resumo com o botão do checkout (nada entre o cliente e o checkout); o número vem do contato da loja", () => {
    const cart = read("src/app/(storefront)/carrinho/page.tsx");
    expect(cart.indexOf("<BulkBuyNotice")).toBeGreaterThan(cart.indexOf("Continuar comprando"));
    expect(cart.indexOf("<BulkBuyNotice")).toBeLessThan(cart.indexOf("<aside"));
    expect(cart).toMatch(/storeContact\(\)/);
  });
  it("catálogo (lista, categoria e busca) e início: cartão depois da lista / da ajuda, com o número vindo do contato da loja", () => {
    const view = read("src/components/store/catalog/catalog-view.tsx");
    expect(view).toMatch(/whatsappUrl\?: string \| null/);
    expect(view.indexOf("<BulkBuyNotice")).toBeGreaterThan(view.indexOf("<HelpBand />"));
    for (const p of ["src/app/(storefront)/c/page.tsx", "src/app/(storefront)/c/[slug]/page.tsx", "src/app/(storefront)/buscar/page.tsx"]) {
      const src = read(p);
      expect(src, p).toMatch(/storeContact\(\)/);
      expect(src, p).toMatch(/whatsappUrl=\{whatsappUrl\}/);
    }
    const home = read("src/app/(storefront)/page.tsx");
    expect(home.indexOf("<BulkBuyNotice")).toBeGreaterThan(home.indexOf('id="ajuda-titulo"'));
    expect(home.indexOf("<BulkBuyNotice")).toBeLessThan(home.indexOf("{/* ===== 6. Portfólio"));
    expect(home).toMatch(/<BulkBuyNotice variant="card" whatsappUrl=\{contact\.whatsappUrl\}/);
  });
  it("nenhum lugar duplica o número ou monta wa.me à mão: tudo vem de storeContact + bulkWhatsappHref", () => {
    for (const f of ["src/components/store/bulk-buy-notice.tsx", "src/components/store/whatsapp-fab.tsx", "config/bulk-purchase.ts"]) expect(read(f)).not.toMatch(/wa\.me\/\d|\b55119\d/);
  });
});

describe("r242 + pedido do dono (06/12): destaque RGB e balão que SAI do ícone", () => {
  const css = read("src/app/globals.css");
  const bloco = (nome: string) => css.match(new RegExp(`\\.store \\.${nome} \\{[^}]*\\}`))?.[0] ?? "";
  it("destaque RGB: usa o degradê que já existe (--st-rgb), sem cor solta; vale no cartão, no balão e na faixa", () => {
    const rgb = bloco("st-rgb-border");
    expect(rgb).toMatch(/var\(--st-rgb\) border-box/);
    expect(rgb).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
    const card = renderToStaticMarkup(createElement(BulkBuyNotice, { variant: "card", whatsappUrl: WA }));
    expect(card).toMatch(/class="[^"]*\bst-rgb-border\b/);
    expect(renderToStaticMarkup(createElement(BulkBuyNotice, { variant: "strip", whatsappUrl: WA }))).toMatch(/st-rgb-line/);
    h.path = "/";
    expect(renderToStaticMarkup(createElement(WhatsAppFab, { href: WA, bulkHref: bulkWhatsappHref(WA) }))).toMatch(/st-wa-note[^"]*\bst-rgb-border\b/);
    expect(card).toContain("bg-[#0d7f3f]");                                          // o botão do WhatsApp continua verde
  });
  it("pop-up: nasce do ícone (origem à direita), 1 vez só, com atraso de segundos; sem animação com movimento reduzido; nunca pisca em laço", () => {
    expect(css).toMatch(/@keyframes st-note-in \{/);
    const regra = css.match(/\.store \.st-wa-note \{[^}]*animation:[^}]*\}/)?.[0] ?? "";
    expect(regra).toMatch(/transform-origin: right center/);
    expect(regra).toMatch(/animation: st-note-in [0-9]+ms [^;]*\b[0-9.]+s both/);   // duração, curva, ATRASO e "both" (escondido até aparecer)
    expect(css).not.toMatch(/animation:[^;]*infinite[^;]*st-note|st-note[^;]*infinite/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^}]*\.st-wa-note \{ animation: none; \}/);
    expect(css.match(/@keyframes st-note-in \{[\s\S]*?\n\}/)?.[0] ?? "").toMatch(/visibility: hidden/);   // sem JavaScript também fica oculto até a hora
  });
  it("r242 M2: entre 640 e 800 px, com a faixa de cookies/estatística aberta, o balão não fica por baixo dela (some enquanto ela está aberta)", () => {
    expect(css).toMatch(/@media \(min-width: 640px\) and \(max-width: 799\.98px\) \{ \.store:has\(\.st-stats\) \.st-wa-note \{ display: none; \} \}/);
  });
  it("r242 B5: a chave do sessionStorage está documentada para a transparência LGPD", () => {
    const doc = read("docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md");
    expect(doc).toContain("infinity.wa-note");
    expect(read("docs/03-funcionalidades/COMPRA_EM_QUANTIDADE.md")).toContain("infinity.wa-note");
  });
  it("o e2e mede o BALÃO (e não só o botão) contra a faixa e a barra de compra", () => {
    const e2e = read("tests/e2e/lgpd-estatistica.spec.ts");
    expect(e2e).toContain("balao-quantidade");
    expect(e2e).toMatch(/\[375, 700, 1440\]/);
  });
});

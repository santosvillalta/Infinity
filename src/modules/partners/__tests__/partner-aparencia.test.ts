/**
 * Arq 51, PR 2 (docs/03-funcionalidades/LINK_PARCEIRO.md §14): textos, cor e logo do parceiro. Só aparência — mas é texto que o dono digita e vai
 * para a loja e para o e-mail, uma cor que pode ficar ilegível e um endereço de imagem que vira `<img src>`. Cada recusa aqui é uma defesa.
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BANNER_PRESETS, MIN_CONTRAST, TEXT_COLORS, checkContrast, contrastLabel, contrastRatio, normalizeHex } from "../partner-color";
import { TEXT_SPECS, effectiveTemplate, parseTemplate, templateParts, templateText } from "../partner-text";
import { DEFAULT_LOGO_OPTIONS, PARTNER_LOGO_URL, colorFromForm, displayFromForm, storedDisplay, withDisplay, withLogo } from "../partner-display";
import { lookLogo, partnerLook } from "../partner-look";
import { orderDiscountLabel } from "../partner-rules";
import { localPartnerLogoRel, localProductPhotoRel, safeOriginalRel } from "@/modules/photo-variants/photo-url";
import { PartnerWelcome } from "@/components/store/partner/partner-welcome";
import { PartnerNote, partnerForPrice, partnerNoteText } from "@/components/store/partner/partner-ui";
import { compareWithExpected } from "@/modules/checkout/checkout.service";
import { formatBRL } from "@/lib/money";

const ID = "3f2b8c1e-0d4a-4b7e-9c11-2a6f5e7d8c90";
const FILE = "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d";
const LOGO = `/uploads/partners/${ID}/${FILE}.png`;
const field = (fn: () => unknown) => { try { fn(); return null; } catch (e) { return (e as { field?: string }).field ?? (e as Error).message; } };
const form = (o: Record<string, string>) => (k: string) => o[k];

describe("cor da faixa: contraste AA (WCAG 2.1) — o painel avisa e o SERVIDOR recusa", () => {
  it("a fórmula: branco × preto = 21; mesma cor = 1", () => {
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#777777")).toBeCloseTo(1, 5);
  });
  it("todas as cores prontas passam no AA com o texto delas", () => {
    for (const p of BANNER_PRESETS) expect(checkContrast(p).ratio, p.id).toBeGreaterThanOrEqual(MIN_CONTRAST);
  });
  it("cor livre ilegível é recusada (cinza #777 com texto branco = 4,47:1); um cinza mais claro com texto escuro passa", () => {
    expect(contrastLabel(contrastRatio("#777777", TEXT_COLORS.claro))).toBe("4,47");
    expect(field(() => colorFromForm(form({ color: "livre", colorBg: "#777777", colorFg: "claro" })))).toBe("colorBg");
    expect(field(() => colorFromForm(form({ color: "livre", colorBg: "#777", colorFg: "escuro" })))).toBe("colorBg");   // 3,96:1
    expect(colorFromForm(form({ color: "livre", colorBg: "#999", colorFg: "escuro" }))).toEqual({ bg: "#999999", fg: TEXT_COLORS.escuro });
  });
  it("4,49 nunca aparece arredondado para 4,5", () => {
    expect(contrastLabel(4.4999)).toBe("4,49");
  });
  it("formato: #RGB, maiúsculas e sem # viram #rrggbb; o resto é recusado", () => {
    expect(normalizeHex("#ABC")).toBe("#aabbcc");
    expect(normalizeHex("1F6FEB")).toBe("#1f6feb");
    for (const v of ["", "red", "#12345", "#1234567", "url(x)", "#12345g", "expression(alert(1))"]) expect(normalizeHex(v), v).toBeNull();
    expect(field(() => colorFromForm(form({ color: "livre", colorBg: "red", colorFg: "claro" })))).toBe("colorBg");
    expect(field(() => colorFromForm(form({ color: "livre", colorBg: "#000000", colorFg: "rosa" })))).toBe("colorFg");
    expect(field(() => colorFromForm(form({ color: "inventada" })))).toBe("color");
  });
  it("padrão da loja = sem cor salva (a faixa acompanha o tema); cor pronta = a do código", () => {
    expect(colorFromForm(form({ color: "padrao" }))).toBeNull();
    expect(colorFromForm(form({}))).toBeNull();
    expect(colorFromForm(form({ color: "grafite" }))).toEqual({ bg: "#16181d", fg: "#ffffff" });
  });
  it("leitura: cor ilegível, de texto fora das duas ou com CSS estranho no banco = cor da loja", () => {
    for (const c of [{ bg: "#777777", fg: "#ffffff" }, { bg: "#000000", fg: "#ff0000" }, { bg: "red;background:url(x)", fg: "#ffffff" }, { bg: 1, fg: 2 }, "x"])
      expect(storedDisplay({ color: c }).color, JSON.stringify(c)).toBeNull();
    expect(storedDisplay({ color: { bg: "#0f7a4f", fg: "#ffffff" } }).color).toEqual({ bg: "#0f7a4f", fg: "#ffffff" });
  });
});

describe("textos: variáveis, negrito e escape", () => {
  it("o padrão de cada posição (PR 3: a faixa diz que os preços já aparecem com o desconto)", () => {
    expect(templateText(TEXT_SPECS.topo.def, { parceiro: "RGBTech", desconto: "10%", validade: "27/12" }))
      .toBe("Bem-vindo, cliente RGBTech! Você tem 10% de desconto em todos os produtos: os preços já aparecem com o desconto. Válido até 27/12.");
    expect(templateParts(TEXT_SPECS.topo.def, { parceiro: "RGBTech", desconto: "10%", validade: "27/12" }).filter((p) => p.bold).map((p) => p.text))
      .toEqual(["Bem-vindo, cliente RGBTech!", "10% de desconto"]);
    expect(templateText(TEXT_SPECS.carrinho.def, { parceiro: "RGBTech" })).toBe("Desconto RGBTech aplicado automaticamente: você não precisa digitar nenhum cupom.");
    expect(templateText(TEXT_SPECS.email.def, { parceiro: "RGBTech" })).toBe("Desconto parceiro RGBTech");
  });
  it("vazio ou igual ao padrão = nada salvo (null); espaços e quebras de linha viram um espaço", () => {
    expect(parseTemplate("topo", "")).toBeNull();
    expect(parseTemplate("topo", "   ")).toBeNull();
    expect(parseTemplate("topo", TEXT_SPECS.topo.def)).toBeNull();
    expect(parseTemplate("topo", "Olá,\n cliente   {parceiro}!")).toBe("Olá, cliente {parceiro}!");
  });
  it("recusa HTML, variável inventada ou de outra posição, chave solta, negrito sem par, controle e texto longo", () => {
    const cases: [Parameters<typeof parseTemplate>[0], string][] = [
      ["topo", "<b>Oi</b> {parceiro}"], ["topo", "Oi <script>alert(1)</script>"], ["topo", "Oi {nome}"], ["topo", "Oi {Parceiro}"], ["topo", "Oi {parceiro"],
      ["topo", "Oi parceiro}"], ["topo", "Oi {{parceiro}}"], ["email", "Desconto {desconto}"], ["pedido", "Desconto {validade}"], ["produto", "Até {validade}"],
      ["topo", "*Oi {parceiro}"], ["email", "*Desconto* {parceiro}"], ["topo", "Oi\u0000{parceiro}"], ["topo", "Oi\u202e{parceiro}"], ["topo", "x".repeat(201)],
      ["email", "x".repeat(61)]];
    for (const [pos, t] of cases) expect(field(() => parseTemplate(pos, t)), `${pos}: ${JSON.stringify(t)}`).toBe(`text_${pos}`);
  });
  it("aceita as variáveis de cada posição e o negrito em pares", () => {
    expect(parseTemplate("topo", "*Oi, {parceiro}!* {desconto} até {validade}")).not.toBeNull();
    expect(parseTemplate("produto", "{parceiro}: *{preco}* (economia de {economia}, {desconto})")).not.toBeNull();
    expect(parseTemplate("checkout", "Você economiza *{economia}* com {parceiro} até {validade}")).not.toBeNull();
    expect(parseTemplate("pedido", "Parceria {parceiro}")).toBe("Parceria {parceiro}");
  });
  it("o VALOR de uma variável nunca liga negrito nem vira variável", () => {
    expect(templateParts("Oi *{parceiro}* e {desconto}", { parceiro: "A*B {desconto}", desconto: "10%" }))
      .toEqual([{ text: "Oi ", bold: false }, { text: "A*B {desconto}", bold: true }, { text: " e 10%", bold: false }]);
  });
  it("na tela, nome ou texto com HTML aparecem como TEXTO (escapados)", () => {
    const html = renderToStaticMarkup(createElement(PartnerWelcome, { name: "<img src=x onerror=alert(1)>", percent: 10, overriddenBy: null, storageKey: "k",
      look: partnerLook({ ...storedDisplay({}), texts: { ...storedDisplay({}).texts, topo: "Oi {parceiro}" } }, "27/12") }));
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });
  it("leitura: texto do banco que não passaria hoje volta ao padrão (nunca derruba a loja)", () => {
    const d = storedDisplay({ texts: { topo: "<b>x</b>", produto: 3, email: "Oi {desconto}", carrinho: "Oi {parceiro}" } });
    expect(d.texts).toEqual({ topo: null, cartoes: null, produto: null, carrinho: "Oi {parceiro}", checkout: null, email: null, pedido: null });
    expect(effectiveTemplate("topo", d.texts.topo)).toBe(TEXT_SPECS.topo.def);
  });
});

describe("textos nas posições", () => {
  const base = storedDisplay({});
  const look = (texts: Partial<typeof base.texts>) => partnerLook({ ...base, texts: { ...base.texts, ...texts } }, "27/12");
  it("faixa do topo usa o texto do painel; o aviso do cupom no lugar continua o da regra", () => {
    const html = renderToStaticMarkup(createElement(PartnerWelcome, { name: "RGBTech", percent: 10, overriddenBy: null, storageKey: "k",
      look: look({ topo: "Parceria *{parceiro}*: {desconto} até {validade}" }) }));
    expect(html).toContain("<span>Parceria </span><b>RGBTech</b><span>: 10% até 27/12</span>");
    // PR 3: com um cupom no lugar, o texto do painel (que fala do desconto nos preços) dá lugar às boas-vindas + a regra
    const cupom = renderToStaticMarkup(createElement(PartnerWelcome, { name: "RGBTech", percent: 10, overriddenBy: "VOLTEI15", storageKey: "k", look: look({ topo: "Os preços já têm {desconto}" }) }));
    expect(cupom).not.toContain("Os preços já têm");
    expect(cupom).toContain("Bem-vindo, cliente RGBTech!");
    expect(cupom).toContain("está valendo no lugar do desconto RGBTech");
  });
  it("aviso do carrinho/checkout: texto do painel com {economia} só no desconto automático", () => {
    const p = { name: "RGBTech", percent: 10, applied: true, overriddenBy: null, look: look({ carrinho: "Você economiza {economia} com {parceiro}", checkout: "Checkout {parceiro} {desconto}" }) };
    expect(partnerNoteText(p, "carrinho", 2500)).toBe(`Você economiza ${formatBRL(2500)} com RGBTech`);
    expect(partnerNoteText(p, "checkout", 2500)).toBe("Checkout RGBTech 10%");
    expect(partnerNoteText({ ...p, applied: false, overriddenBy: "VOLTEI15" }, "carrinho", 0)).toMatch(/Com o cupom VOLTEI15 você economiza mais/);
  });
  it("página do produto e cartões: texto, logo do cadastro e selo (se marcado para o lugar); sem logo o selo continua, com o nome", () => {
    const withLogo = partnerLook({ ...base, logo: { url: LOGO }, logoOptions: { plate: "escura", show: { ...DEFAULT_LOGO_OPTIONS.show, produto: false } } }, "27/12");
    const r = partnerForPrice("produto", { name: "RGBTech", percent: 10, positions: base.positions, look: withLogo }, null)!;
    expect(r.text).toBe(TEXT_SPECS.produto.def);
    expect(r.logo?.src).toBe(LOGO); expect(r.seal).toBe(false);
    const sem = partnerForPrice("produto", { name: "RGBTech", percent: 10, positions: base.positions, look: partnerLook(base, "x") }, null)!;
    expect(sem).toMatchObject({ logo: null, seal: true });
    expect(partnerForPrice("cartoes", { name: "RGBTech", percent: 10, positions: base.positions, look: withLogo }, null)).toMatchObject({ seal: true, text: TEXT_SPECS.cartoes.def });
  });
  it("e-mail e página do pedido: texto do painel com o nome CONGELADO no pedido; posição desligada = 'Desconto'", () => {
    const order = { partnerDiscount: true, partnerName: "RGBTech", couponCode: "PARCEIRO-X", partner: { display: { texts: { email: "Parceria {parceiro}", pedido: "Pedido {parceiro}" } } } };
    expect(orderDiscountLabel(order, "email")).toBe("Parceria RGBTech");
    expect(orderDiscountLabel(order, "pedido")).toBe("Pedido RGBTech");
    expect(orderDiscountLabel({ ...order, partner: { display: { positions: { ...base.positions, email: false } } } }, "email")).toBe("Desconto");
    expect(orderDiscountLabel({ ...order, partner: null }, "email")).toBe("Desconto parceiro RGBTech");
  });
});

describe("logo: endereço, versão leve e plaquinha", () => {
  it("endereço aceito: só o do armazenamento (local ou S3/R2), pasta partners, nomes uuid, PNG/JPG/WebP", () => {
    expect(PARTNER_LOGO_URL.test(LOGO)).toBe(true);
    expect(PARTNER_LOGO_URL.test(`https://cdn.exemplo.com.br/loja/partners/${ID}/${FILE}.webp`)).toBe(true);
    for (const u of [`javascript:alert(1)//partners/${ID}/${FILE}.png`, `data:image/png;base64,AAA`, `/uploads/partners/${ID}/${FILE}.svg`, `/uploads/products/${ID}/${FILE}.png`,
      `/uploads/partners/${ID}/../${FILE}.png`, `http://x.com/partners/${ID}/${FILE}.png`, `https://x.com/a b/partners/${ID}/${FILE}.png`, `//evil.com/partners/${ID}/${FILE}.png`,
      `https://x.com/partners/${ID}/${FILE}.png?x=1`, `/uploads/partners/${ID}/${FILE}.png"onerror="x`])
      expect(PARTNER_LOGO_URL.test(u), u).toBe(false);
    expect(storedDisplay({ logo: { url: "javascript:alert(1)" } }).logo).toBeNull();
    expect(() => withLogo({}, { url: "/uploads/x.svg" })).toThrow();
  });
  it("a rota de fotos leves aceita partners/ e products/ — e nenhuma outra pasta", () => {
    expect(safeOriginalRel(["partners", ID, `${FILE}.png`])).toBe(`partners/${ID}/${FILE}.png`);
    for (const top of ["customers", "_variantes", "attachments", "Partners", "partners2"]) expect(safeOriginalRel([top, ID, `${FILE}.png`]), top).toBeNull();
    expect(localPartnerLogoRel(LOGO)).toBe(`partners/${ID}/${FILE}.png`);
    expect(localPartnerLogoRel(`/uploads/products/${ID}/${FILE}.png`)).toBeNull();
    expect(localProductPhotoRel(LOGO)).toBeNull();   // a regra das fotos de PRODUTO não muda
  });
  it("versão leve (320 px) no armazenamento local; S3/CDN = só o original", () => {
    expect(lookLogo({ url: LOGO }, DEFAULT_LOGO_OPTIONS)).toEqual({ src: LOGO, srcSet: `/fotos/v1/320/partners/${ID}/${FILE}.png 320w`, plate: "escura" });
    expect(lookLogo({ url: `https://cdn.x.com/partners/${ID}/${FILE}.png` }, DEFAULT_LOGO_OPTIONS)!.srcSet).toBeNull();
    expect(lookLogo(null, DEFAULT_LOGO_OPTIONS)).toBeNull();
  });
  it("faixa com logo: plaquinha de altura fixa, texto alternativo = nome; sem logo = o selo com o nome", () => {
    const d = storedDisplay({ logo: { url: LOGO } });
    const com = renderToStaticMarkup(createElement(PartnerWelcome, { name: "RGBTech", percent: 10, overriddenBy: null, storageKey: "k", look: partnerLook(d, "27/12") }));
    expect(com).toMatch(/class="[^"]*h-8 @min-\[40rem\]:h-9[^"]*" data-testid="logo-parceiro"/);
    expect(com).toContain('alt="RGBTech"');
    expect(com).toContain("bg-[#0b0b0c]");
    const sem = renderToStaticMarkup(createElement(PartnerWelcome, { name: "RGBTech", percent: 10, overriddenBy: null, storageKey: "k", look: partnerLook(storedDisplay({}), "27/12") }));
    expect(sem).not.toContain("<img"); expect(sem).toContain('data-testid="selo-parceria"');
    const oculta = renderToStaticMarkup(createElement(PartnerWelcome, { name: "RGBTech", percent: 10, overriddenBy: null, storageKey: "k",
      look: partnerLook({ ...d, logoOptions: { plate: "clara", show: { ...DEFAULT_LOGO_OPTIONS.show, topo: false } } }, "27/12") }));
    expect(oculta).not.toContain("<img");
  });
  it("aviso do carrinho com selo marcado para o carrinho (e desmarcado no checkout)", () => {
    const look = partnerLook({ ...storedDisplay({ logo: { url: LOGO } }), logoOptions: { plate: "clara", show: { ...DEFAULT_LOGO_OPTIONS.show, checkout: false } } }, "27/12");
    const p = { name: "RGBTech", percent: 10, applied: true, overriddenBy: null, look };
    expect(renderToStaticMarkup(createElement(PartnerNote, { partner: p, where: "carrinho" }))).toContain('alt="RGBTech"');
    expect(renderToStaticMarkup(createElement(PartnerNote, { partner: p, where: "checkout" }))).not.toContain("<img");
  });
  it("faixa com cor salva: a cor vai no estilo; sem cor, as classes do tema", () => {
    const cor = renderToStaticMarkup(createElement(PartnerWelcome, { name: "R", percent: 10, overriddenBy: null, storageKey: "k", look: partnerLook({ ...storedDisplay({}), color: { bg: "#0f7a4f", fg: "#ffffff" } }, "x") }));
    expect(cor).toContain("background-color:#0f7a4f;color:#ffffff");
    expect(cor).not.toContain("bg-st-ink");
    const tema = renderToStaticMarkup(createElement(PartnerWelcome, { name: "R", percent: 10, overriddenBy: null, storageKey: "k", look: partnerLook(storedDisplay({}), "x") }));
    expect(tema).toContain("bg-st-ink text-st-bg");
  });
});

describe("formulário → display (o formulário e o envio da logo não apagam um ao outro)", () => {
  const all = { pos_topo: "on", pos_cartoes: "on", pos_produto: "on", pos_carrinho: "on", pos_checkout: "on", pos_email: "on", pos_pedido: "on" };
  it("salvar o formulário mantém a logo enviada; enviar a logo mantém textos, cor e opções", () => {
    const d = displayFromForm(form({ ...all, text_topo: "Oi {parceiro}", color: "verde", logoPlate: "clara", logo_topo: "on" }));
    const saved = withDisplay({ logo: { url: LOGO }, futuro: 1 }, d);
    expect(saved).toEqual({ logo: { url: LOGO }, futuro: 1, positions: d.positions, texts: { topo: "Oi {parceiro}" }, color: { bg: "#0f7a4f", fg: "#ffffff" },
      logoOptions: { plate: "clara", show: { topo: true, cartoes: false, produto: false, carrinho: false, checkout: false } } });
    expect(withLogo(saved, { url: LOGO.replace(".png", ".webp") })).toEqual({ ...saved, logo: { url: LOGO.replace(".png", ".webp") } });
    const semLogo: Record<string, unknown> = { ...saved }; delete semLogo.logo;
    expect(withLogo(saved, null)).toEqual(semLogo);
  });
  it("voltar para a cor da loja apaga a cor salva", () => {
    expect(withDisplay({ color: { bg: "#0f7a4f", fg: "#ffffff" } }, displayFromForm(form({ ...all, color: "padrao" })))).not.toHaveProperty("color");
  });
  it("texto inválido no formulário = recusa com o campo da posição", () => {
    expect(field(() => displayFromForm(form({ ...all, text_produto: "Só {validade}" })))).toBe("text_produto");
  });
});

describe("r250-c C-3: campo ausente no 'Finalizar' = a tela não mostrou desconto de parceiro", () => {
  const lines = [{ offerId: "0b0e2f6a-1c3d-4e5f-8a9b-0c1d2e3f4a5b", quantity: 1, unitPriceCents: 10000 }];
  const expected = { totalCents: 9000, shippingCents: 0, lines };
  it("parceiro apareceu depois da revisão (mesmo total) → recusado", () => {
    expect(compareWithExpected(expected, { lines, shippingCents: 0, totalCents: 9000, partnerDiscount: true })).not.toBeNull();
  });
  it("sem parceiro dos dois lados → passa; campo enviado igual → passa", () => {
    expect(compareWithExpected(expected, { lines, shippingCents: 0, totalCents: 9000, partnerDiscount: false })).toBeNull();
    expect(compareWithExpected(expected, { lines, shippingCents: 0, totalCents: 9000 })).toBeNull();
    expect(compareWithExpected({ ...expected, partnerDiscount: true }, { lines, shippingCents: 0, totalCents: 9000, partnerDiscount: true })).toBeNull();
  });
});

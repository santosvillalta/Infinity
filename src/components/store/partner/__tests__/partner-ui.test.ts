/** Arq 51: os textos do desconto do parceiro no carrinho e no checkout (leitor de tela lê o mesmo texto; nada depende de cor). */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { discountRowLabel, partnerForPrice, partnerNoteText } from "../partner-ui";
import { partnerLook } from "@/modules/partners/partner-look";
import { storedDisplay } from "@/modules/partners/partner-display";
import { PartnerWelcome } from "../partner-welcome";

describe("textos do parceiro", () => {
  it("linha do desconto: parceiro com nome e %; cupom com o código; senão 'Desconto'", () => {
    expect(discountRowLabel({ code: null, partner: { name: "RGBTech", percent: 10 } })).toBe("Desconto parceiro RGBTech (10%)");
    expect(discountRowLabel({ code: "VOLTEI10", partner: null })).toBe("Desconto (cupom VOLTEI10)");
    expect(discountRowLabel(null)).toBe("Desconto");
  });
  it("aviso: automático, ou o cupom digitado quando ele economiza mais (dono, 20/12: vale o maior; um desconto por pedido)", () => {
    expect(partnerNoteText({ name: "RGBTech", percent: 10, applied: true, overriddenBy: null })).toMatch(/aplicado automaticamente/);
    expect(partnerNoteText({ name: "RGBTech", percent: 10, applied: false, overriddenBy: "VOLTEI10" })).toBe(
      "Com o cupom VOLTEI10 você economiza mais do que com o desconto RGBTech (10%), então vale ele. Vale um desconto por pedido.");
    expect(partnerNoteText(null)).toBeNull();
    expect(partnerNoteText({ name: "RGBTech", percent: 10, applied: false, overriddenBy: null })).toBeNull();
  });
  it("a faixa não é fixa (fica no fluxo: não cobre cabeçalho, botões nem a caixa de compra) e é rotulada", () => {
    const src = readFileSync("src/components/store/partner/partner-welcome.tsx", "utf8");
    expect(src).not.toMatch(/\b(fixed|sticky)\b/);
    expect(src).toMatch(/<section aria-label=/);
    expect(src).toMatch(/aria-expanded/);
  });
});

describe("r250: o aviso não promete o que o checkout desmente", () => {
  const base = { name: "RGBTech", percent: 10, applied: false, overriddenBy: "FRETEZERO" };
  const faixa = (overriddenBy: string | null, dependsOnShipping: boolean) => renderToStaticMarkup(createElement(PartnerWelcome, { name: "RGBTech", percent: 10, look: partnerLook(storedDisplay({}), "27/12"), overriddenBy, dependsOnShipping, storageKey: "k" }));
  it("M-2: cupom de frete grátis no carrinho (frete ainda desconhecido) → diz que o checkout decide, nunca 'está valendo'", () => {
    const t = partnerNoteText({ ...base, dependsOnShipping: true })!;
    for (const p of ["FRETEZERO", "frete", "checkout", "RGBTech (10%)"]) expect(t).toContain(p);
    expect(t).not.toMatch(/economiza mais/); expect(t).toMatch(/compara/); expect(t).toMatch(/o maior/);
    expect(partnerNoteText({ ...base, dependsOnShipping: false })).toMatch(/economiza mais/);
  });
  it("M-2: a faixa usa o mesmo cuidado", () => {
    expect(faixa("FRETEZERO", true)).not.toMatch(/economiza mais/);
    expect(faixa("FRETEZERO", true)).toContain("checkout");
    expect(faixa("FRETEZERO", false)).toMatch(/economiza mais com ele/);
    // PR 3: com um cupom no lugar os preços voltam ao cheio — a faixa não pode dizer que eles já aparecem com o desconto
    for (const s of [true, false]) { expect(faixa("FRETEZERO", s)).not.toMatch(/já aparecem/); expect(faixa("FRETEZERO", s)).toContain("Bem-vindo, cliente RGBTech!"); }
    expect(faixa(null, false)).toMatch(/já aparecem com o desconto/);
  });
  it("B-2: a página do produto só promete o preço do parceiro quando nenhum cupom digitado está no lugar", () => {
    const positions = { topo: true, cartoes: true, produto: true, carrinho: true, checkout: true, email: true, pedido: true };
    const p = { name: "RGBTech", percent: 10, positions };
    expect(partnerForPrice("produto", p, null)).toEqual({ name: "RGBTech", percent: 10 });
    expect(partnerForPrice("produto", p, { overriddenBy: null })).toEqual({ name: "RGBTech", percent: 10 });
    expect(partnerForPrice("produto", p, { overriddenBy: "CINCO" })).toBeNull();
    expect(partnerForPrice("produto", { ...p, positions: { ...positions, produto: false } }, null)).toBeNull();
    // PR 3: os cartões seguem a MESMA regra, com a posição deles
    expect(partnerForPrice("cartoes", { ...p, positions: { ...positions, produto: false } }, null)).toEqual({ name: "RGBTech", percent: 10 });
    expect(partnerForPrice("cartoes", { ...p, positions: { ...positions, cartoes: false } }, null)).toBeNull();
    expect(partnerForPrice("cartoes", p, { overriddenBy: "CINCO" })).toBeNull();
    expect(partnerForPrice("produto", null, null)).toBeNull();
  });
  it("B-9: um botão só, e o aria-controls aponta para um id que existe (o foco é provado no E2E)", () => {
    const html = faixa(null, false);
    const id = /aria-controls="([^"]+)"/.exec(html)![1];
    expect(html).toContain(` id="${id}"`);
    expect(html.match(/<button/g)).toHaveLength(1);
    // recolhida e aberta usam o MESMO botão e o MESMO id: dois ramos com botões próprios derrubavam o foco
    expect(readFileSync("src/components/store/partner/partner-welcome.tsx", "utf8").match(/<button/g)).toHaveLength(1);
  });
});

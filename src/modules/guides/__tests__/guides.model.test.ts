import { describe, expect, it } from "vitest";
import { GUIDE_TEXT_DEFAULTS } from "@config/guides";
import { inlineParts, parseGuide, publishProblems, resolveGuideTexts, type GuideDoc } from "../guides.model";

const base: GuideDoc = {
  kind: "peca", crumb: "Qual CI", title: "Qual CI o módulo usa", cardTitle: "Qual CI o módulo usa", cardSummary: "Onde está o código.",
  seoTitle: "Qual CI o módulo de LED usa", seoDescription: "Veja o que anotar antes de comprar.", slug: "qual-ci-o-modulo-usa",
  answer: "O código está *escrito no próprio chip*.", blocks: [{ type: "heading", text: "Como achar" }], checks: [],
};
const with_ = (over: Partial<Record<keyof GuideDoc, unknown>>) => ({ ...base, ...over });
const links = (n: number) => ({ type: "links", title: "Peças", items: Array.from({ length: n }, () => ({ label: "Manutenção", target: { type: "maintenance" } })) });

describe("guias: validação", () => {
  it("aceita um guia completo; JSON estragado, vazio ou de outro formato vira null (o guia some, a loja continua)", () => {
    expect(parseGuide(base)?.title).toBe("Qual CI o módulo usa");
    for (const lixo of [null, undefined, 3, "x", [], {}, with_({ blocks: "x" }), with_({ blocks: [{ type: "script", text: "a" }] })]) expect(parseGuide(lixo)).toBeNull();
  });

  it("recusa marcação HTML em qualquer texto (título, resposta, bloco, rótulo de link)", () => {
    for (const bad of ["<a href=x>oi</a>", "fim </p>", "<!-- x -->", "<SCRIPT>"]) {
      expect(parseGuide(with_({ title: bad }))).toBeNull();
      expect(parseGuide(with_({ answer: bad }))).toBeNull();
      expect(parseGuide(with_({ blocks: [{ type: "paragraph", text: bad }] }))).toBeNull();
      expect(parseGuide(with_({ blocks: [{ type: "links", title: "Peças", items: [{ label: bad, target: { type: "maintenance" } }] }] }))).toBeNull();
    }
    expect(parseGuide(with_({ answer: "320 mm ÷ 128 = 2,5 e 1 < 2" }))).not.toBeNull();
  });

  it("limites do plano: título 90, endereço 80, Google 60 e 155, resposta 500, 40 blocos, parágrafo 1200, tabela 6 × 15, 12 links", () => {
    const ok = (o: Parameters<typeof with_>[0]) => parseGuide(with_(o)) !== null;
    expect([ok({ title: "a".repeat(90) }), ok({ title: "a".repeat(91) })]).toEqual([true, false]);
    expect([ok({ slug: "a".repeat(80) }), ok({ slug: "a".repeat(81) })]).toEqual([true, false]);
    for (const slug of ["Com Espaço", "a_b", "-a", "a-", "a--b", "../a"]) expect(ok({ slug })).toBe(false);
    expect([ok({ seoTitle: "a".repeat(60) }), ok({ seoTitle: "a".repeat(61) })]).toEqual([true, false]);
    expect([ok({ seoDescription: "a".repeat(155) }), ok({ seoDescription: "a".repeat(156) })]).toEqual([true, false]);
    expect([ok({ answer: "a".repeat(500) }), ok({ answer: "a".repeat(501) })]).toEqual([true, false]);
    const h = { type: "heading", text: "a" };
    expect([ok({ blocks: Array(40).fill(h) }), ok({ blocks: Array(41).fill(h) })]).toEqual([true, false]);
    expect([ok({ blocks: [{ type: "paragraph", text: "a".repeat(1200) }] }), ok({ blocks: [{ type: "paragraph", text: "a".repeat(1201) }] })]).toEqual([true, false]);
    const table = (cols: number, rows: number, cells = cols) => ({ blocks: [{ type: "table", head: Array(cols).fill("h"), rows: Array(rows).fill(Array(cells).fill("c")) }] });
    expect([ok(table(6, 15)), ok(table(7, 1)), ok(table(2, 16)), ok(table(2, 1, 3))]).toEqual([true, false, false, false]);
    expect([ok({ blocks: [links(6), links(6)] }), ok({ blocks: [links(6), links(7)] })]).toEqual([true, false]);
  });

  it("publicar: recusa com item de conferência sem marcar e com guia inválido; libera quando tudo conferido", () => {
    const check = { id: "P2", question: "A tabela bate?", done: false };
    expect(publishProblems(with_({ checks: [check] }))).toEqual(["Confira antes de publicar: A tabela bate?"]);
    // marcar não é responder "sim" (r261): `done` sozinho segura; "não" segura com recado próprio
    expect(publishProblems(with_({ checks: [{ ...check, done: true }] }))).toEqual(["Confira antes de publicar: A tabela bate?"]);
    expect(publishProblems(with_({ checks: [{ ...check, answer: "nao" }] }))[0]).toMatch(/Você marcou “Não”/);
    expect(publishProblems(with_({ checks: [{ ...check, done: true, answer: "sim" }] }))).toEqual([]);
    expect(publishProblems(with_({ title: "" })).length).toBeGreaterThan(0);
  });

  it("*negrito* e `código` viram partes; asterisco solto continua texto", () => {
    expect(inlineParts("a *b* c `d` e")).toEqual([{ text: "a " }, { text: "b", bold: true }, { text: " c " }, { text: "d", code: true }, { text: " e" }]);
    expect(inlineParts("2 * 3")).toEqual([{ text: "2 * 3" }]);
  });

  it("textos das telas: sem nada salvo ou salvo estragado valem os do desenho aprovado", () => {
    expect(resolveGuideTexts(undefined)).toEqual(GUIDE_TEXT_DEFAULTS);
    expect(resolveGuideTexts({ footerLabel: "<b>x</b>" })).toEqual(GUIDE_TEXT_DEFAULTS);
    expect(resolveGuideTexts("x")).toEqual(GUIDE_TEXT_DEFAULTS);
    expect(resolveGuideTexts({ footerLabel: "Ajuda" })).toEqual({ ...GUIDE_TEXT_DEFAULTS, footerLabel: "Ajuda" });
  });
});

/**
 * R-228 (docs/03-funcionalidades/MANUTENCAO_CELULAR.md; "sim" do dono ao desenho, 27/12/2026): /manutencao mais curta no celular.
 * Só apresentação: ordem nova das seções, `<details>` no celular e tudo aberto no computador, "Antes e depois" com o cartão pequeno do R-226
 * (4 no celular, 8 no computador, "Ver mais consertos" com foco no 1º cartão novo). NENHUM texto some do HTML; âncoras, formulário,
 * JSON-LD de serviço e de perguntas iguais. Nada de feed, preço ou produto.
 */
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/link", () => ({ default: (p: { href: string; children: unknown; className?: string }) => createElement("a", { href: p.href, className: p.className }, p.children as never) }));

import { Collapse } from "../collapse";
import { CASES_DESKTOP, CASES_PHONE, CASES_STEP, showBeforeAfter } from "../maintenance-cases-rules";
import { MaintenanceCases } from "../maintenance-cases";
import { hashTargetId } from "../collapse-hash";
import type { PortfolioCase } from "../home-content";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const page = read("src/app/(storefront)/manutencao/page.tsx");
const css = read("src/app/globals.css");

const item = (n: number): PortfolioCase => ({ key: `c${n}`, panelType: `Painel ${n}`, problem: "p", solution: "s", href: `/manutencao/trabalhos/painel-${n}`, kind: { name: "Reparo" } as never, before: null, after: null, more: null });
const items = (n: number) => Array.from({ length: n }, (_, i) => item(i + 1));
const render = (n: number) => renderToStaticMarkup(createElement(MaintenanceCases, { items: items(n) }));
const cardsHtml = (html: string) => html.split(/<li[ >]/).slice(1);

describe("1) ordem nova: a mesma no celular e no computador (e no HTML, para teclado e leitor de tela)", () => {
  const ordem = [
    ["abertura", "MAINTENANCE_HEADER.h1"],
    ["antes e depois", 'id="trabalhos"'],
    ["sintomas", 'aria-labelledby="sintomas-titulo"'],
    ["formulário", 'id="solicitar"'],
    ["como funciona", 'aria-labelledby="como-titulo"'],
    ["duas formas", 'aria-labelledby="formas-titulo"'],
    ["pacotes", 'id="pacotes"'],
    ["o que a gente conserta", 'aria-labelledby="conserta-titulo"'],
    ["para qualquer negócio", 'aria-labelledby="quem-titulo"'],
    ["guias", 'aria-labelledby="guias-titulo"'],
    ["perguntas", 'aria-labelledby="faq-titulo"'],
    ["chamada final", 'aria-labelledby="final-titulo"'],
  ] as const;
  it("abertura → Antes e depois → sintomas → formulário → Como funciona → Duas formas → Pacotes → O que a gente conserta → Para qualquer negócio → Guias → Perguntas → chamada final", () => {
    let ant = -1;
    for (const [nome, marca] of ordem) {
      const i = page.indexOf(marca);
      expect(i, `${nome}: ${marca}`).toBeGreaterThan(-1);
      expect(i, `${nome} vem depois da seção anterior`).toBeGreaterThan(ant);
      ant = i;
    }
  });
  it("as âncoras seguem: #solicitar, #pacotes e #trabalhos, todas com margem para o cabeçalho fixo", () => {
    for (const id of ["solicitar", "pacotes", "trabalhos"]) expect(page).toMatch(new RegExp(`id="${id}"[^>]*scroll-mt-24`));
  });
});

describe("2) nenhum texto some; JSON-LD, formulário e perguntas iguais", () => {
  it("todo conteúdo de antes continua desenhado pela página (agora dentro de <details> no celular)", () => {
    for (const k of ["MAINTENANCE_STEPS.map", "MAINTENANCE_REPAIRS.items.map", "MAINTENANCE_REPAIRS.shopText", "MAINTENANCE_REPAIRS.shopLink", "MAINTENANCE_SEGMENTS.map", "MAINTENANCE_ONSITE",
      "pk.ways.map", "pk.includes.map", "pk.excludes", "WARRANTY_TEXT", "p.audience", "p.frequency", "p.items.map", "Preço sob consulta", "valor combinado na proposta",
      "Pedir proposta", "Todos os pacotes incluem", "Formas de atendimento", "Garantia", "Não inclui", "Reparo avulso", "Manutenção preventiva", "faq.map", "f.a"]) expect(page, k).toContain(k);
  });
  it("JSON-LD de serviço e de perguntas, formulário e FAQ: as mesmas chamadas de antes", () => {
    expect(page).toContain("<JsonLd data={[maintenanceServiceJsonLd(contact.name, pk.plans, locality), faqJsonLd(faq)]} />");
    expect(page).toContain("<MaintenanceWizard whatsappUrl={contact.whatsappUrl} />");
    expect(page).toContain("const faq = maintenanceFaq(pk);");
    expect(page).toContain("maintenanceGuides()");
  });
  it("a página não ganha texto novo de SEO nem busca nada novo (preço, feed, produto)", () => {
    expect(page).not.toMatch(/getProduct|listProducts|feed|priceCents|formatBRL/);
  });
});

describe("3) <details> no celular, tudo aberto no computador", () => {
  const html = renderToStaticMarkup(createElement(Collapse as never, { summary: createElement("span", null, "Reparo avulso"), className: "card" }, createElement("p", null, "Texto que continua no HTML")));
  it("fechado por padrão no HTML (celular), com o conteúdo presente e o resumo nativo", () => {
    expect(html).toMatch(/^<details\b/);
    expect(html).not.toMatch(/<details[^>]* open/);
    expect(html).toContain("<summary");
    expect(html).toContain("Texto que continua no HTML");
    expect(html).toContain("st-collapse");
  });
  it("resumo com alvo de toque ≥ 44 px, sem depender de hover, e indicador +/– só no celular", () => {
    expect(html).toMatch(/<summary[^>]*min-h-14/);
    expect(html).toMatch(/md:hidden/);
    expect(html).toContain("group-open:hidden");
  });
  it("a página usa Collapse em: Como funciona, Reparo avulso, cada pacote, Todos os pacotes incluem, Formas de atendimento e O que a gente conserta", () => {
    expect((page.match(/<Collapse\b/g) ?? []).length).toBeGreaterThanOrEqual(6);
    expect(page).toContain("<CollapseController />");
    expect((page.match(/<details\b/g) ?? []).length).toBe(1);                              // só o FAQ (sanfona também no computador, como no desenho)
  });
  it("CSS: a partir de 768 px o conteúdo aparece mesmo com o <details> fechado (::details-content) e o resumo vira título comum", () => {
    expect(css).toMatch(/@media \(min-width: 768px\) \{[^}]*\.store \.st-collapse::details-content \{[^}]*content-visibility: visible/);
    expect(css).toMatch(/\.store \.st-collapse > summary \{[^}]*list-style: none/);
    expect(css).toMatch(/\.store \.st-collapse > summary::-webkit-details-marker \{ display: none; \}/);
  });
  it("CollapseController: abre tudo no computador em TODO navegador (leitor de tela não anuncia 'recolhido' em bloco aberto), tira o resumo do Tab, abre os pacotes pela âncora e não age no celular além disso", () => {
    const c = read("src/components/store/collapse-controller.tsx");
    expect(c).toMatch(/^"use client";/);
    expect(c).toContain("(min-width: 768px)");
    expect(c).toMatch(/\.open = true/);
    expect(c).toContain("tabIndex = -1");
    expect(c).toContain("hashchange");
    expect(c).toMatch(/closest\("details/);
    expect(c).toContain("preventDefault");                                                  // no computador o resumo não fecha nada
    expect(c).not.toContain("cssWorks");                                                    // B-3 (r264): abre no computador mesmo quando o CSS já mostra o conteúdo
    expect(c).toContain("openedByUs");                                                      // e só fecha, ao voltar ao celular, o que ele mesmo abriu
    expect(c).toContain("beforeprint");                                                     // B-2 (r264): impressão sai com tudo aberto também sem ::details-content
  });
  it("B-1 (r264): endereço malformado depois do # nunca derruba a página (decodeURIComponent estourava com '#%')", () => {
    for (const h of ["#%", "#100%", "#%E0%A4%A", "#%zz", "#", ""]) expect(hashTargetId(h), JSON.stringify(h)).toBeNull();
    expect(hashTargetId("#pacotes")).toBe("pacotes");
    expect(hashTargetId("#a%20b")).toBe("a b");
    const c = read("src/components/store/collapse-controller.tsx");
    expect(c).toContain("hashTargetId(");
    expect(c).not.toMatch(/decodeURIComponent/);                                            // a única decodificação passa pelo ajudante com try/catch
    expect(read("src/components/store/collapse-hash.ts")).toMatch(/try \{[\s\S]*decodeURIComponent[\s\S]*\} catch/);
  });
  it("B-2 (r264): impresso, todo bloco sai com o conteúdo (a folha A4 tem menos de 768 px), sem os sinais +/–", () => {
    expect(css).toMatch(/@media print \{[^}]*\.store \.st-collapse::details-content \{[^}]*content-visibility: visible/);
    expect(css).toMatch(/@media print \{[\s\S]*\.store \.st-collapse > summary svg \{ display: none; \}/);
  });
  it("N-3 (r264): o resumo só deixa de aceitar clique onde o navegador SABE mostrar o conteúdo sozinho (@supports), senão ficaria preso fechado", () => {
    expect(css).toMatch(/@supports selector\(::details-content\) \{\s*@media \(min-width: 768px\) \{\s*\.store \.st-collapse > summary \{ pointer-events: none; \}/);
    expect(css).not.toMatch(/@media \(min-width: 768px\) \{[^}]*\.st-collapse::details-content \{[^}]*\}[^}]*pointer-events/);
  });
});

describe("4) Antes e depois: só a partir do 2º conserto; 4 no celular, 8 no computador, depois 'Ver mais consertos'", () => {
  it("regra de aparecer: 0 e 1 conserto não mostram a seção (o 1º já é a capa da abertura); a partir de 2, sim; exemplo de desenvolvimento sempre", () => {
    expect(showBeforeAfter(0, false)).toBe(false);
    expect(showBeforeAfter(1, false)).toBe(false);
    expect(showBeforeAfter(2, false)).toBe(true);
    expect(showBeforeAfter(10, false)).toBe(true);
    expect(showBeforeAfter(3, true)).toBe(true);
    expect([CASES_PHONE, CASES_DESKTOP, CASES_STEP]).toEqual([4, 8, 8]);
  });
  it("a página só desenha a seção quando showBeforeAfter manda e liga o 'Ver os projetos' a /trabalhos", () => {
    expect(page).toMatch(/showBeforeAfter\(/);
    expect(page).toMatch(/<MaintenanceCases\b/);
    expect(page).toMatch(/href="\/trabalhos"[^>]*>[^<]*(projetos|Projetos)/);
    expect(page).not.toMatch(/inclusive instala/i);
  });
  it("grade de 2 colunas no celular e 4 no computador, com o cartão pequeno do R-226 (ProjectCard) e títulos h3 (a seção já tem h2)", () => {
    const html = render(2);
    expect(html).toMatch(/grid-cols-2/);
    expect(html).toMatch(/md:grid-cols-4/);
    expect(html).toContain("Painel 1");
    expect(html).toMatch(/<h3\b/);
    expect(html).not.toMatch(/<h2\b/);
  });
  it("vídeo não baixa na lista: nenhum <video> nem <source> no cartão", () => {
    expect(render(10)).not.toMatch(/<video|<source/);
  });
  it.each([[0, 0], [1, 1], [2, 2], [4, 4], [5, 5], [8, 8], [9, 9], [10, 10]])("com %i conserto(s) todos estão no HTML (%i cartões)", (n, esperado) => {
    expect(cardsHtml(render(n)).filter((c) => c.includes("Painel ")).length).toBe(esperado);
  });
  it("10 consertos: celular mostra 4 (do 5º em diante escondido), computador mostra 8 (do 9º em diante escondido); texto todo no HTML", () => {
    const li = cardsHtml(render(10));
    const cls = (n: number) => li[n - 1].slice(0, li[n - 1].indexOf(">"));
    for (const n of [1, 2, 3, 4]) expect(cls(n), `cartão ${n}`).not.toMatch(/hidden/);
    for (const n of [5, 6, 7, 8]) { expect(cls(n), `cartão ${n}`).toMatch(/max-md:hidden/); expect(cls(n)).not.toMatch(/(^|[\s"])hidden([\s"]|$)/); }
    for (const n of [9, 10]) expect(cls(n), `cartão ${n}`).toMatch(/(^|[\s"])hidden([\s"]|$)/);
  });
  it("botão 'Ver mais consertos': aparece a partir do 5º no celular e do 9º no computador; com 4 ou menos, nunca", () => {
    for (const n of [0, 1, 2, 3, 4]) expect(render(n), `${n}`).not.toContain("Ver mais consertos");
    const cinco = render(5), oito = render(8), dez = render(10);
    for (const h of [cinco, oito, dez]) expect(h).toContain("Ver mais consertos");
    expect(cinco).toMatch(/<button[^>]*md:hidden[^>]*>[^<]*Ver mais consertos/);        // 5 a 8: só no celular
    expect(oito).toMatch(/<button[^>]*md:hidden[^>]*>[^<]*Ver mais consertos/);
    expect(dez).not.toMatch(/<button[^>]*md:hidden[^>]*>[^<]*Ver mais consertos/);      // 9 ou mais: nos dois
  });
  it("toque ≥ 44 px no botão e sem JavaScript os cartões escondidos aparecem (<noscript>)", () => {
    expect(render(10)).toMatch(/<button[^>]*min-h-11/);
    expect(render(10)).toMatch(/<noscript>[\s\S]*st-case-hidden/);
  });
  it("'Ver mais' mostra mais 8 por vez e leva o FOCO ao 1º cartão novo (revisão r262 B-2)", () => {
    const m = read("src/components/store/maintenance-cases.tsx");
    expect(m).toMatch(/^"use client";/);
    expect(m).toMatch(/useState/);
    expect(m).toMatch(/\.focus\(/);
    expect(m).toContain("data-case-index");
    expect(m).toMatch(/matchMedia\("\(min-width: 768px\)"\)/);
    expect(m).toMatch(/aria-live|role="status"/);                                          // quem usa leitor de tela ouve quantos aparecem
  });
});

describe("5) cartão pequeno do R-226 reaproveitado, sem mexer no que já existe", () => {
  it("ProjectCard aceita o nível do título (h2 por padrão, h3 dentro de uma seção)", () => {
    const c = read("src/components/store/project-card.tsx");
    expect(c).toMatch(/heading\??: "h2" \| "h3"/);
    expect(c).toMatch(/heading = "h2"/);
  });
  it("o cartão antigo (PortfolioCard) deixa de ser usado pela Manutenção e o vídeo segue só como capa", () => {
    expect(page).not.toMatch(/PortfolioCard\b/);
    expect(page).toMatch(/PortfolioSide/);                                                 // a abertura (antes/depois do 1º conserto) continua
  });
});

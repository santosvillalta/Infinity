import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/** Arq 43 (29/11): a loja aparecer para quem busca CONSERTO de painel de LED — só com o que o dono confirmou (docs/03-funcionalidades/SEO.md §15). */
const h = vi.hoisted(() => ({ brands: [] as string[], settings: {} as Record<string, string> }));
vi.mock("@config/env", () => ({ env: { NEXT_PUBLIC_SITE_URL: "https://infinityled.com.br", SEARCH_INDEXING: "on" } }));
vi.mock("@/modules/settings/settings.service", () => ({ getSetting: async (k: string, fb: unknown) => h.settings[k] ?? fb }));
vi.mock("@/modules/settings/store-contact", () => ({ storeContact: async () => ({ name: "Infinity LED" }) }));
vi.mock("../seo.public-repo", () => ({ categoryBrandNames: async () => h.brands }));

import { businessLocality, categoryMetadata, maintenanceServiceJsonLd, portfolioCaseSeo, TITLE_MAX } from "../seo.service";
import { MAINTENANCE_HEADER, MAINTENANCE_PROOF, MAINTENANCE_REPAIRS, MAINTENANCE_SEO, MAINTENANCE_SYMPTOMS_TITLE, MAINTENANCE_ONSITE, MAINTENANCE_STEPS, maintenanceFaq } from "@config/maintenance-page";
import { DEFAULT_MAINTENANCE_PLANS } from "@config/maintenance-plans";
import { categoryServiceText } from "@config/category-service";
import { PORTFOLIO_PAGE } from "@config/portfolio";
import { storeDefaults } from "@config/store";

const faq = maintenanceFaq(DEFAULT_MAINTENANCE_PLANS);
const pageWords = JSON.stringify([MAINTENANCE_HEADER, MAINTENANCE_PROOF, MAINTENANCE_REPAIRS, MAINTENANCE_SYMPTOMS_TITLE, faq]);

describe("/manutencao — as palavras que as pessoas buscam", () => {
  it("São Paulo e telão aparecem no TEXTO da página, no título e na descrição", () => {
    expect(pageWords).toContain("São Paulo");
    expect(pageWords).toMatch(/telão/i);
    expect(MAINTENANCE_HEADER.h1).toBe("Manutenção e conserto de painéis de LED");
    expect(MAINTENANCE_SEO.title).toBe("Manutenção e conserto de painel de LED em São Paulo");
    expect(MAINTENANCE_SEO.title.length).toBeLessThanOrEqual(60);   // r240: o Google corta perto de 60 — "São Paulo" não pode ficar de fora
    expect(MAINTENANCE_SEO.description).toMatch(/telão de LED em São Paulo/);
    expect(MAINTENANCE_SEO.description).toContain("90 dias de garantia no serviço");   // a garantia saiu do título, não da descrição
    expect(MAINTENANCE_SEO.description.length).toBeLessThanOrEqual(155);
  });
  it("o que é consertado, só o confirmado: fonte, receiving card, telão, letreiro e painel de outra marca ou de outro lugar", () => {
    const repairs = JSON.stringify(MAINTENANCE_REPAIRS);
    expect(MAINTENANCE_REPAIRS.items.map((i) => i.title)).toEqual(["Pixels e LEDs apagados", "Módulos", "Trilhas e curto na placa", "Fonte", "Receiving card (placa receptora)"]);   // pixel/LED e módulo: "sim" do dono em 30/11
    for (const re of [/pixels|LEDs/i, /módulos/i, /trilhas/i, /fonte/i, /receiving card/i, /configuração/i, /telão|telões/i, /letreiro/i, /outra marca/i, /outro lugar/i]) expect(repairs).toMatch(re);
    const answers = faq.map((f) => `${f.q} ${f.a}`).join("\n");
    expect(answers).toMatch(/telão[\s\S]*letreiro/i);
    expect(answers).toMatch(/fonte[\s\S]*receiving card/i);
    expect(answers).toMatch(/vendem a peça/i);
    const shop = faq.find((f) => f.q.includes("vendem a peça"))!.a;
    expect(shop).toBe("Sim. A loja vende peças de reposição para painel de LED.");   // r240 M3: sem lista que envelhece com o catálogo
  });
  it("conserto no local (dono, 29/11): só a cidade de São Paulo — e quem é de fora continua sabendo o que fazer", () => {
    expect(MAINTENANCE_ONSITE).toBe("Conserto no local na cidade de São Paulo");
    expect(MAINTENANCE_PROOF.map((p) => p.text)).toContain(MAINTENANCE_ONSITE);
    const answers = faq.filter((f) => !f.q.startsWith("Como funciona a manutenção preventiva")).map((f) => f.a);
    const said = [...MAINTENANCE_PROOF.map((p) => p.text), ...MAINTENANCE_STEPS.map((x) => x.text), ...answers, maintenanceServiceJsonLd("Infinity LED", []).description as string]
      .flatMap((t) => t.split(/(?<=\.)\s+/)).filter((sentence) => /no local|até o local/i.test(sentence));
    expect(said.length).toBeGreaterThanOrEqual(4);                                    // etiqueta, passo a passo, perguntas e JSON-LD
    for (const sentence of said) expect(sentence).toMatch(/cidade de São Paulo/);
    expect(answers.join(" ")).toMatch(/levar ou enviar/);
    const city = faq.find((f) => f.q === "Vocês atendem a minha cidade?")!.a;
    expect(city).toContain("O conserto no local é feito só na cidade de São Paulo");
    expect(city).toMatch(/nas outras cidades, você envia o painel ou a Infinity busca, com o frete por sua conta/);
    expect(MAINTENANCE_STEPS[2].text).toMatch(/Só na cidade de São Paulo/);
    expect(readFileSync("src/app/(storefront)/manutencao/page.tsx", "utf8")).toContain("MAINTENANCE_ONSITE");
  });
  it("o que não foi confirmado continua fora: preço, \"grátis\", \"24 horas\", emergência, Grande São Paulo", () => {
    const all = JSON.stringify([MAINTENANCE_HEADER, MAINTENANCE_PROOF, MAINTENANCE_STEPS, MAINTENANCE_REPAIRS, MAINTENANCE_SYMPTOMS_TITLE, faq]);
    expect(all).not.toMatch(/R\$|gr[aá]tis|24 ?h|emerg|qualquer marca|na hora|mesmo dia|Grande São Paulo|\bABC\b|região metropolitana/i);
  });
  it("a página desenha os textos desta fonte única (nada de H1 ou rótulo escrito de novo no TSX)", () => {
    const src = readFileSync("src/app/(storefront)/manutencao/page.tsx", "utf8");
    for (const k of ["MAINTENANCE_HEADER.eyebrow", "MAINTENANCE_HEADER.h1", "MAINTENANCE_HEADER.question", "MAINTENANCE_SYMPTOMS_TITLE", "MAINTENANCE_REPAIRS"]) expect(src).toContain(k);
  });
  it("r240: a cidade do Service vem da mesma fonte do Organization (o painel vence a config; placeholder não vale)", async () => {
    expect(await businessLocality()).toBe("São Paulo");
    h.settings["seo.locality"] = "[CONFIGURAR_CIDADE]";
    expect(await businessLocality()).toBe("São Paulo");
    h.settings["seo.locality"] = "Campinas";
    expect(await businessLocality()).toBe("Campinas");
    delete h.settings["seo.locality"];
    expect((maintenanceServiceJsonLd("Infinity LED", [], "Campinas") as { areaServed: unknown[] }).areaServed[0]).toEqual({ "@type": "City", name: "Campinas" });
    expect((maintenanceServiceJsonLd("Infinity LED", [], null) as { areaServed: unknown[] }).areaServed).toEqual([{ "@type": "Country", name: "Brasil" }]);
    expect(readFileSync("src/app/(storefront)/manutencao/page.tsx", "utf8")).toContain("businessLocality()");
  });
  it("Service (JSON-LD): atende a cidade da base e o Brasil; sem preço nem avaliação", () => {
    const j = maintenanceServiceJsonLd("Infinity LED", []) as { areaServed: unknown; description: string };
    expect(j.areaServed).toEqual([{ "@type": "City", name: "São Paulo" }, { "@type": "Country", name: "Brasil" }]);
    expect(j.description).toContain("São Paulo");
    expect(j.description).toContain("conforme a disponibilidade da agenda");
    expect(JSON.stringify(j)).not.toMatch(/price|rating|review/i);
  });
});

describe("trabalhos — título e descrição com o nome do serviço", () => {
  const base = { panelType: "Painel P3.9 Outdoor", problem: "Curtos e danos nas trilhas.", solution: "Trilhas reconstruídas." };
  const repair = { ...base, kind: { code: "repair", name: "Reparo", maintenance: true } };
  it("reparo: \"reparo de painel de LED\", sem o \"Reparo. Problema:\" repetido; cabe em 60 com o nome da loja", () => {
    const s = portfolioCaseSeo(repair);
    expect(s.title).toBe("Painel P3.9 Outdoor — reparo de painel de LED");
    expect(s.absoluteTitle).toBe(false);
    expect(`${s.title} | Infinity LED`.length).toBeLessThanOrEqual(60);
    expect(s.description).toBe("Reparo de painel de LED: Curtos e danos nas trilhas. Trilhas reconstruídas.");
  });
  it("outro tipo de manutenção (preventiva) não vira \"reparo\"", () => {
    expect(portfolioCaseSeo({ ...base, kind: { code: "preventive", name: "Preventiva", maintenance: true } }).title).toBe("Painel P3.9 Outdoor — manutenção de painel de LED");
  });
  it("instalação e outros serviços ficam como estavam (não são conserto)", () => {
    const s = portfolioCaseSeo({ ...base, kind: { code: "installation", name: "Instalação", maintenance: false } });
    expect(s.title).toBe("Painel P3.9 Outdoor — antes e depois");
    expect(s.description).toBe("Instalação. Necessidade: Curtos e danos nas trilhas. O que foi feito: Trilhas reconstruídas.");
  });
  it("r240: o título do trabalho tem teto — nunca passa de 60, com ou sem o nome da loja, sem cortar palavra no meio", () => {
    const rendered = (s: { title: string; absoluteTitle: boolean }) => (s.absoluteTitle ? s.title : `${s.title} | ${storeDefaults.name}`);
    const longos = ["Painel de fachada outdoor P5 da loja do centro", "Globo de LED no Museu do Amanhã e no Rock in Rio", "Instalação e Manutenção do GLOBO no Rock-in-Rio com estrutura completa de alimentação elétrica"];
    for (const panelType of longos) for (const kind of [repair.kind, { code: "installation", name: "Instalação", maintenance: false }]) {
      const s = portfolioCaseSeo({ ...base, panelType, kind });
      expect(rendered(s).length).toBeLessThanOrEqual(TITLE_MAX);
      expect(panelType.startsWith(s.title.split(" — ")[0])).toBe(true);
    }
    expect(portfolioCaseSeo({ ...base, panelType: longos[0], kind: repair.kind }).title).toBe("Painel de fachada outdoor P5 da loja do centro — reparo");
  });
  it("/trabalhos diz de onde é a Infinity", () => {
    expect(PORTFOLIO_PAGE.description).toContain("São Paulo");
    expect(PORTFOLIO_PAGE.description.length).toBeLessThanOrEqual(155);
  });
});

describe("categorias de manutenção — descrição própria quando o painel não tem uma", () => {
  const cat = (slug: string, over: Partial<{ description: string | null; seoDescription: string | null }> = {}) =>
    ({ name: "Insumos de manutenção", slug, description: null, seoTitle: null, seoDescription: null, ...over });
  it.each(["insumos-manutencao", "kits-manutencao"])("%s: fala de painel de LED e do serviço, até 155, sem preço nem promessa", async (slug) => {
    const d = String((await categoryMetadata(cat(slug))).description);
    expect(d).toBe(categoryServiceText(slug)!.description);
    expect(d).toMatch(/painel de LED/);
    expect(d).toMatch(/manutenção/);
    expect(d.length).toBeLessThanOrEqual(155);
    expect(d).not.toMatch(/R\$|gr[aá]tis|estoque|pronta entrega|melhor|P2\.9|P3\.9/i);   // nada que envelhece quando o catálogo muda
  });
  it("o texto do banco vence o padrão do código; outra categoria não muda", async () => {
    expect((await categoryMetadata(cat("insumos-manutencao", { description: "Texto do dono." }))).description).toBe("Texto do dono.");
    expect((await categoryMetadata(cat("insumos-manutencao", { seoDescription: "SEO do dono." }))).description).toBe("SEO do dono.");
    expect(categoryServiceText("fontes")).toBeNull();
    expect(categoryServiceText("constructor")).toBeNull();
  });
});

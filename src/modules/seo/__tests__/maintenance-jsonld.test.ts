import { describe, expect, it, vi } from "vitest";

/** JSON-LD da página de Manutenção — só com o que o dono confirmou (docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §5.6 e §8). */
vi.mock("@config/env", () => ({ env: { NEXT_PUBLIC_SITE_URL: "https://infinityled.com.br", SEARCH_INDEXING: "on" } }));
vi.mock("@/modules/settings/settings.service", () => ({ getSetting: async (_k: string, fb: unknown) => fb }));
vi.mock("@/modules/settings/store-contact", () => ({ storeContact: async () => ({ name: "Infinity Technology" }) }));
vi.mock("../seo.public-repo", () => ({ sitemapProducts: async () => [], sitemapCategories: async () => [], settingsUpdatedAt: async () => new Map() }));

import { composeSitemap, faqJsonLd, maintenanceServiceJsonLd } from "../seo.service";
import { maintenanceFaq } from "@config/maintenance-page";
import { DEFAULT_MAINTENANCE_PLANS as D } from "@config/maintenance-plans";

const MAINTENANCE_FAQ = maintenanceFaq(D);

type ServiceLd = Record<string, unknown> & { hasOfferCatalog: { itemListElement: { itemOffered: { name: string } }[] } };
type FaqLd = { "@type": string; mainEntity: { name: string; acceptedAnswer: unknown }[] };

describe("JSON-LD da Manutenção", () => {
  it("Service: tipo, quem presta, São Paulo e Brasil, as duas modalidades e os 3 pacotes — SEM preço", () => {
    const j = maintenanceServiceJsonLd("Infinity Technology", D.plans) as unknown as ServiceLd;
    expect(j).toMatchObject({ "@type": "Service", serviceType: "Manutenção de painéis de LED", url: "https://infinityled.com.br/manutencao",
      provider: { "@type": "Organization", name: "Infinity Technology", url: "https://infinityled.com.br/" }, areaServed: [{ "@type": "City", name: "São Paulo" }, { "@type": "Country", name: "Brasil" }] });
    const names = j.hasOfferCatalog.itemListElement.map((o) => o.itemOffered.name);
    expect(names).toEqual(["Reparo avulso", ...D.plans.map((p) => `Manutenção preventiva — ${p.name}`)]);
    expect(JSON.stringify(j)).not.toMatch(/price|"7 dias"|certificad|gr[aá]tis/i);
  });
  it("FAQPage sai da MESMA lista que desenha as perguntas; sem HTML nas respostas", () => {
    const j = faqJsonLd(MAINTENANCE_FAQ) as unknown as FaqLd;
    expect(j["@type"]).toBe("FAQPage");
    expect(j.mainEntity.map((q) => q.name)).toEqual(MAINTENANCE_FAQ.map((f) => f.q));
    expect(j.mainEntity[0].acceptedAnswer).toEqual({ "@type": "Answer", text: MAINTENANCE_FAQ[0].a });
  });
  it("as verdades do dono: 90 dias conforme a lei, diagnóstico depois da chegada; nada de 7 dias, certificado, diagnóstico grátis/pago", () => {
    const all = JSON.stringify({ MAINTENANCE_FAQ, D });
    expect(all).toMatch(/90 dias de garantia no serviço, conforme a lei/);
    expect(all).toMatch(/depois que o painel chega/);
    expect(all).not.toMatch(/7 dias|certificad|diagnóstico (grátis|gratuito|pago|cobrado)|\d+ ?%/i);
  });
  it("sitemap: a página de cada trabalho publicado entra, com a data", () => {
    const d = new Date("2026-10-24T10:00:00Z");
    const s = composeSitemap({ products: [], categories: [], institutional: [], portfolio: [{ slug: "painel-p10-abc123", updatedAt: d }] });
    expect(s).toContainEqual({ url: "https://infinityled.com.br/manutencao/trabalhos/painel-p10-abc123", lastModified: d, changeFrequency: "monthly", priority: 0.5 });
  });
});

describe("o que o dono edita nos pacotes chega à página e ao JSON-LD sem contradição", () => {
  it("a resposta da preventiva cita os pacotes, as frequências e as formas salvas; sem pacote, um texto neutro", () => {
    const edited = { plans: [{ ...D.plans[0], name: "Básico", frequency: "Revisão a cada 2 meses" }], ways: [{ title: "Visita no local", text: "x" }] };
    const a = maintenanceFaq(edited).find((f) => f.q.startsWith("Como funciona a manutenção preventiva"))!.a;
    expect(a).toContain("Básico"); expect(a).toContain("a cada 2 meses"); expect(a).toContain("visita no local");
    expect(a).not.toMatch(/Essencial|Profissional|Total|todo mês/);
    expect(maintenanceFaq({ plans: [], ways: [] }).find((f) => f.q.startsWith("Como funciona"))!.a).not.toMatch(/pacotes —/);
    const j = maintenanceServiceJsonLd("Infinity Technology", edited.plans) as unknown as ServiceLd;
    expect(j.hasOfferCatalog.itemListElement.map((o) => o.itemOffered.name)).toEqual(["Reparo avulso", "Manutenção preventiva — Básico"]);
  });
});

describe("as verdades do dono valem também no TEXTO das páginas (revisão do #129)", () => {
  it("página de Manutenção, página do trabalho e textos fixos: sem promessa que o dono não confirmou", async () => {
    const { readFileSync } = await import("node:fs");
    const src = ["src/app/(storefront)/manutencao/page.tsx", "src/app/(storefront)/manutencao/trabalhos/[slug]/page.tsx", "config/maintenance-page.ts", "config/maintenance-plans.ts"]
      .map((f) => readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").replace(/className=("[^"]*"|\{`[^`]*`\})/g, "")).join("\n");   // só o texto que vai para a tela (sem comentários nem classes de estilo)
    expect(src).not.toMatch(/7 dias|certificad|gr[aá]tis|gratuit|m[áa]xim[ao]|com fotos|mais escolhido|\d+ ?%|Grande São Paulo/i);   // conserto no local: confirmado em 29/11, só a cidade (busca-manutencao.test.ts)
    expect(src).toMatch(/depois que o painel chega/);
    expect(src).toMatch(/conforme a lei/);
  });
  it("SEO 17/11/2026: o JSON-LD também traz conserto, telão de LED e assistência técnica, mantendo o prazo 'depois que o painel chega' (D-10)", async () => {
    const j = maintenanceServiceJsonLd("Infinity Technology", D.plans) as unknown as ServiceLd;
    expect(JSON.stringify(j)).toMatch(/Conserto e manutenção de painéis e telões de LED, com assistência técnica/);
    expect(JSON.stringify(j)).toContain("depois que o painel chega");
  });
});

/**
 * Foto do CABEÇALHO das páginas (marca, passo 7), tirada na `main` antes da troca: imagem de compartilhamento, logo do Google e os
 * caminhos dos arquivos da marca (o selo do e-mail já é coberto pela foto dourada dos e-mails). Nada disso pode mudar um caractere. `BRAND_HEAD_UPDATE=1` regrava (só se mudar DE PROPÓSITO).
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ env: { NEXT_PUBLIC_SITE_URL: "https://loja.exemplo.test", SEARCH_INDEXING: "on" } }));
vi.mock("@config/env", () => ({ env: h.env }));
vi.mock("@/modules/settings/settings.service", () => ({ getSetting: async (_k: string, fb: unknown) => fb }));
vi.mock("@/modules/settings/store-contact", () => ({ storeContact: async () => ({ name: "Loja Exemplo", whatsappDigits: null, whatsappUrl: null, email: null, legalName: null, cnpj: null, address: null }) }));
vi.mock("../seo.public-repo", () => ({
  sitemapProducts: async () => [], sitemapCategories: async () => [], categoryBrandNames: async () => [], publishedProductTitleSources: async () => [],
  settingsUpdatedAt: async () => new Map(), sitemapPortfolio: async () => [], sitemapGuides: async () => [],
}));

import { storeBrandFiles } from "@config/store";
import { metadata as rootMetadata } from "@/app/layout";
import * as Seo from "../seo.service";

const FILE = path.join(__dirname, "brand-head-golden.json");
const org = (logoUrl: string | null) => Seo.organizationFromData({ name: "Loja Exemplo", legalName: null, cnpj: null, address: null, email: null, whatsappDigits: null, locality: null, region: null, postalCode: null, areasServed: [], sameAs: [], logoUrl });

async function now() {
  return JSON.parse(JSON.stringify({
    files: storeBrandFiles,
    defaultOgImage: Seo.DEFAULT_OG_IMAGE,
    defaultLogoPath: Seo.DEFAULT_LOGO_PATH,
    root: { openGraph: rootMetadata.openGraph, twitter: rootMetadata.twitter },
    page: await Seo.pageMetadata({ title: "Início", path: "/", index: true }),
    pageComFoto: await Seo.pageMetadata({ title: "Produto", path: "/p/x", index: true, images: [{ url: "/fotos/x.jpg", alt: "x" }] }),
    orgPadrao: org(null),
    orgComLogoDoPainel: org("/logo-propria.png"),
    orgLogoInvalida: org("http://inseguro.test/x.png"),
  }));
}

describe("cabeçalho das páginas (foto da main)", () => {
  it("imagem de compartilhamento, logo do Google e caminhos iguais à foto guardada", async () => {
    const cur = await now();
    if (process.env.BRAND_HEAD_UPDATE) { writeFileSync(FILE, JSON.stringify(cur, null, 1) + "\n"); return; }
    expect(cur).toEqual(JSON.parse(readFileSync(FILE, "utf8")));
  });
  it("a foto tem conteúdo: a imagem padrão e a logo quadrada aparecem", async () => {
    const txt = JSON.stringify(await now());
    expect(txt).toContain("https://loja.exemplo.test/brand/og-infinity.png");
    expect(txt).toContain("https://loja.exemplo.test/brand/icon-512.png");
  });
});

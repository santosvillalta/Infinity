import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@config/env", () => ({ env: { NEXT_PUBLIC_SITE_URL: "https://infinityled.com.br", SEARCH_INDEXING: "on" } }));
vi.mock("@/modules/settings/settings.service", () => ({ getSetting: async (_k: string, fb: unknown) => fb }));
vi.mock("@/modules/settings/store-contact", () => ({ storeContact: async () => ({ name: "Infinity Technology" }) }));
vi.mock("../seo.public-repo", () => ({ sitemapProducts: async () => [], sitemapCategories: async () => [], settingsUpdatedAt: async () => new Map() }));

import { composeSitemap } from "../seo.service";

describe("/manutencao/trabalhos (sem slug) — SEO 17/11/2026", () => {
  const src = readFileSync("src/app/(storefront)/manutencao/trabalhos/page.tsx", "utf8");
  it("redireciona de forma PERMANENTE para a lista pública /trabalhos (era 404)", () => {
    expect(src).toMatch(/import \{ permanentRedirect \} from "next\/navigation"/);
    expect(src).toContain('permanentRedirect("/trabalhos")');
  });
  it("o endereço de redirecionamento não entra no sitemap", () => {
    const urls = JSON.stringify(composeSitemap({ products: [], categories: [], institutional: [], portfolio: [] } as never));
    expect(urls).not.toMatch(/\/manutencao\/trabalhos"/);
  });
});

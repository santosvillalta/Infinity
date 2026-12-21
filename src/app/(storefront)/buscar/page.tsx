import { CatalogView } from "@/components/store/catalog/catalog-view";
import { SearchTracker } from "@/components/store/catalog/search-tracker";
import { SEARCH } from "@config/search";
import { createRateLimiter } from "@/lib/rate-limit";
import { trustedRequestIp } from "@/lib/request-ip";
import { sanitizeQueryForAnalytics } from "@/modules/search/sanitize";
import { issueSearchReceipt } from "@/modules/search/search-receipts";
import { storeContact } from "@/modules/settings/store-contact";
import { currentPricePartner } from "@/components/store/partner/current-partner";
import { loadCatalog } from "../c/load-catalog";

/** Busca nunca é indexada (resultado muda com o catálogo e a consulta é livre). */
export const metadata = { title: "Busca", robots: { index: false, follow: true } };

// limite SUAVE por IP (em memória): cliente normal nunca chega perto; abuso recebe aviso em vez de consulta ao banco
const limiter = createRateLimiter(SEARCH.rate.searchPerIp);

export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const hasQ = typeof raw.q === "string" && raw.q.trim() !== "";
  const ip = hasQ ? await trustedRequestIp() : null;   // R-33: só origem confiável; null = sem política (sem limite por IP)
  const limited = !!ip && !limiter.hit(`busca:${ip}`).allowed;
  const [{ state, result }, { whatsappUrl }] = await Promise.all([loadCatalog(limited ? { ...raw, q: undefined } : raw), storeContact()]);
  // recibo: o que o SERVIDOR mostrou (consulta saneada, sem PII) — base dos eventos de busca
  let searchId: string | null = null;
  if (state.q && result.search && !limited) {
    const s = sanitizeQueryForAnalytics(state.q, SEARCH.maxQueryLength);
    searchId = issueSearchReceipt({ query: s.query, redacted: s.redacted, results: result.total, productIds: result.items.map((i) => i.id),
      engine: result.search.engine, ms: result.search.ms, page: state.page, didYouMean: !!result.search.didYouMean, problemLike: result.search.problemLike });
  }
  const partner = await currentPricePartner("cartoes");
  return (<>
    {limited && <p role="status" className="mx-auto mt-4 max-w-7xl px-4 text-sm text-st-muted md:px-6 lg:px-8">Muitas buscas seguidas. Aguarde um minuto e tente de novo.</p>}
    <CatalogView mode="search" basePath="/buscar" state={state} result={result} demo={{ enabled: false, items: [] }} search={result.search ?? null} whatsappUrl={whatsappUrl} partner={partner} />
    {searchId && <SearchTracker searchId={searchId} items={result.items.map((i) => ({ productId: i.id, slug: i.slug }))} />}
  </>);
}

/**
 * Medição dos anúncios (R-220): a FIAÇÃO nas telas, travada pelo código-fonte (como `stats-notice.test.ts`). Sem isto, uma edição futura
 * poderia carregar o Google sem consentimento, medir pedido não pago ou esconder a recusa. Os comportamentos em si estão em
 * `google-ads-client.test.ts` e `tests/db/conversion-measurement.test.ts`.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8");
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? (n === "__tests__" ? [] : walk(p)) : [p]; });
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\])\/\/.*$/gm, "$1");

describe("layout da loja", () => {
  const layout = read("src/app/(storefront)/layout.tsx");
  it("só monta a etiqueta e a faixa com a medição CONFIGURADA; a etiqueta recebe o consentimento do cookie", () => {
    expect(layout).toMatch(/adsCfg && ads && <GoogleAdsTag conversionId=\{adsCfg\.conversionId\} consent=\{ads\.consent\}/);
    expect(layout).toMatch(/const ads = adsCfg \? adsConsentState\(/);
    expect(layout).toMatch(/showConsentBanner = !!ads\?\.askUser/);
  });
  it("a faixa de cookies fica no ramo que NÃO é o checkout (dentro do FocusAware, depois do rodapé completo)", () => {
    const a = layout.indexOf("<CookieConsentBanner"); const rodape = layout.indexOf('<footer className="mt-16'); const fim = layout.indexOf("</FocusAware>");
    expect(a).toBeGreaterThan(rodape); expect(a).toBeLessThan(fim);
  });
  it("a faixa de cookies tem prioridade sobre a de estatística (nunca as duas juntas)", () => {
    expect(layout).toMatch(/showStatsNotice = !showConsentBanner &&/);
  });
  it("link 'Preferências de cookies' no rodapé só com a medição ligada", () => {
    expect(layout).toMatch(/adsCfg \? FOOTER_GROUPS\.map/);
    expect(layout).toContain("/institucional/privacidade#cookies");
  });
});

describe("etiqueta e evento", () => {
  const tag = read("src/components/store/ads/google-ads-tag.tsx");
  it("a etiqueta só carrega com 'granted', só na lista fechada de páginas, e recarrega a página se a navegação interna sai da lista (A-1/A-2)", () => {
    expect(tag).toMatch(/syncGoogleAds\(window as unknown as AdsWindowLike, document as unknown as AdsDocLike, \{ pathname, consent, conversionId, reload: \(\) => window\.location\.reload\(\) \}\)/);
    expect(tag).toMatch(/\[pathname, consent, conversionId\]/);                  // a cada troca de página
    expect(tag).not.toMatch(/startsWith\("\/checkout"\)/);   // a regra é a lista fechada, não "tudo menos checkout" (o comportamento está em google-ads-client.test.ts)
  });
  it("a página do pedido só tem o evento vindo de purchaseConversionFor (consentimento + pago) e nunca derruba a página", () => {
    const page = read("src/app/(storefront)/pedido/[id]/page.tsx");
    expect(page).toMatch(/purchaseConversionFor\(id, adsConsent\)\.catch\(\(\) => null\)/);
    expect(page).toMatch(/\{adsEvent && <PurchaseConversionEvent \{\.\.\.adsEvent\} \/>\}/);
    expect(page.indexOf('redirect("/meus-pedidos")')).toBeLessThan(page.indexOf("purchaseConversionFor("));   // o acesso ao pedido é provado ANTES
  });
  it("a página do pedido não ganhou nenhuma escrita (só leitura)", () => {
    const service = code(read("src/modules/conversion-measurement/ads.service.ts"));
    const compra = service.slice(service.indexOf("export async function purchaseConversionFor"));
    expect(compra).not.toMatch(/\.(create|update|upsert|delete)\w*\(/);
  });
});

describe("faixa de cookies: aceitar e recusar iguais, nada pré-marcado, sem hover", () => {
  const ui = read("src/components/store/ads/cookie-consent.tsx");
  it("os dois botões têm exatamente a mesma classe (mesmo destaque)", () => {
    const cls = [...ui.matchAll(/<button type="submit" name="choice" value="(denied|granted)"[^>]*className="([^"]+)"/g)];
    const banner = cls.slice(0, 2);
    expect(banner.map((m) => m[1]).sort()).toEqual(["denied", "granted"]);
    expect(banner[0][2]).toBe(banner[1][2]);
  });
  it("nada pré-marcado e nada depende de hover", () => {
    expect(ui).not.toMatch(/defaultChecked|checked=|type="checkbox"/);
    expect(ui).not.toMatch(/hover:|onMouse/);
  });
  it("o cookie de escolha é próprio, httpOnly e só aceita os dois valores", () => {
    const action = read("src/app/(storefront)/cookies/actions.ts");
    expect(action).toMatch(/raw === "granted" \|\| raw === "denied"/);
    expect(action).toMatch(/httpOnly: true/);
  });
});

describe("nenhum HTML injetável e nenhum dado pessoal no módulo", () => {
  const files = [...walk("src/modules/conversion-measurement"), ...walk("src/components/store/ads")];
  it("sem dangerouslySetInnerHTML, innerHTML nem eval", () => {
    for (const f of files) expect(code(read(f)), f).not.toMatch(/dangerouslySetInnerHTML|innerHTML|\beval\(|new Function\(/);
  });
  it("o cliente do Google não lê nome, e-mail, telefone, CPF nem endereço (nem faz 'set user_data')", () => {
    const client = code(read("src/modules/conversion-measurement/google-ads-client.ts"));
    expect(client).not.toMatch(/user_data["'`]\s*,\s*\{|customerSnapshot|shippingAddress|cpf|phone|email/i);
  });
  it("o serviço só seleciona campos de valor e status do pedido (nunca snapshot de cliente nem endereço)", () => {
    const service = code(read("src/modules/conversion-measurement/ads.service.ts"));
    expect(service).not.toMatch(/customerSnapshot|shippingAddress|customer:|notesCustomer/);
  });
});

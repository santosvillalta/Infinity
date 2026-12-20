/**
 * R-221 (Arq 51 — docs/03-funcionalidades/LINK_PARCEIRO.md §3): o link de parceiro e o `?parceiro=` NUNCA viram open redirect, nunca
 * entram no painel/API e apelido estranho só "some" (sem cookie, sem erro).
 */
import { describe, expect, it } from "vitest";
import { normalizePartnerSlug, partnerLinkRedirect, safePartnerDest, PARTNER_SLUG } from "../partner-link";

describe("apelido do link", () => {
  it("aceita minúsculas, números e hífen no meio; normaliza maiúscula e espaço nas pontas", () => {
    expect(normalizePartnerSlug("rgbtech")).toBe("rgbtech");
    expect(normalizePartnerSlug(" RGBTech ")).toBe("rgbtech");
    expect(normalizePartnerSlug("loja-2")).toBe("loja-2");
    expect(normalizePartnerSlug("a")).toBe("a");
  });
  it("recusa o resto (vira null: o link segue sem desconto)", () => {
    for (const bad of ["", "-rgb", "rgb-", "rgb tech", "rgb_tech", "rgbtéch", "../admin", "a".repeat(41), "rgb.tech", "rgb%20", null, 1, {}, undefined])
      expect(normalizePartnerSlug(bad), String(bad)).toBeNull();
  });
  it("o formato é o mesmo do CHECK da migration", () => {
    expect(PARTNER_SLUG.source).toBe("^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$");
  });
});

describe("destino depois do link (sem open redirect)", () => {
  it("caminho interno passa, com a consulta e sem o parâmetro do parceiro", () => {
    expect(safePartnerDest("/p/fita-led")).toBe("/p/fita-led");
    expect(safePartnerDest("/busca?q=pixel&parceiro=rgbtech")).toBe("/busca?q=pixel");
    expect(safePartnerDest("/")).toBe("/");
  });
  it("qualquer coisa fora da loja, do painel, da API ou o próprio link → home", () => {
    for (const bad of ["https://mal.example", "//mal.example", "/\\mal.example", "\\\\mal", "javascript:alert(1)", "/admin", "/admin/pedidos", "/API/x", "/_next/x",
      "/parceiro/rgbtech", "/parceiro", "/p/x\u0000y", "/p/\nx", "p/x", "", "/" + "a".repeat(600), null, 42])
      expect(safePartnerDest(bad), String(bad)).toBe("/");
  });
});

describe("?parceiro= em qualquer página (middleware)", () => {
  const go = (u: string) => partnerLinkRedirect(new URL(u))?.toString() ?? null;
  it("página da loja com apelido válido → passa pela rota do link e volta para a mesma página", () => {
    expect(go("https://loja.test/p/fita?parceiro=rgbtech")).toBe("https://loja.test/parceiro/rgbtech?para=%2Fp%2Ffita");
    expect(go("https://loja.test/busca?q=led&parceiro=RGBTech")).toBe("https://loja.test/parceiro/rgbtech?para=%2Fbusca%3Fq%3Dled");
    expect(go("https://loja.test/?parceiro=rgbtech")).toBe("https://loja.test/parceiro/rgbtech");
  });
  it("apelido em formato inválido → só limpa o parâmetro (sem cookie, sem erro)", () => {
    expect(go("https://loja.test/p/fita?parceiro=../admin")).toBe("https://loja.test/p/fita");
    expect(go("https://loja.test/p/fita?parceiro=")).toBe("https://loja.test/p/fita");
  });
  it("sem o parâmetro, no painel, na API ou no próprio link → nada muda", () => {
    expect(go("https://loja.test/p/fita")).toBeNull();
    expect(go("https://loja.test/admin?parceiro=rgbtech")).toBeNull();
    expect(go("https://loja.test/api/x?parceiro=rgbtech")).toBeNull();
    expect(go("https://loja.test/parceiro/rgbtech?parceiro=outro")).toBeNull();
  });
});

describe("autorrevisão Arq 51 (segurança): o destino continua interno DEPOIS de a URL ser normalizada", () => {
  // o `new URL` resolve "." e ".." e deixa "//evil.com" como caminho — que, no redirecionamento, vira outro SITE (open redirect)
  const ataques = ["/.//evil.com", "/x/..//evil.com", "/..//evil.com/a", "/%2e//evil.com", "/%2E%2e//evil.com", "/x/.././/evil.com?a=1", "/.///evil.com"];
  it.each(ataques)("%s → nunca sai da loja", (raw) => {
    const dest = safePartnerDest(raw);
    expect(new URL(dest, "https://loja.test/").origin).toBe("https://loja.test");
    expect(dest).toBe("/");
  });
  it("pontos no meio do caminho também não chegam ao painel nem à API", () => {
    for (const raw of ["/x/../admin", "/./api/health", "/%2e/admin/pedidos"]) expect(safePartnerDest(raw)).toBe("/");
  });
  it("?parceiro= num caminho com barras duplas não sai da loja", () => {
    for (const u of ["https://loja.test//evil.com?parceiro=rgbtech", "https://loja.test//evil.com?parceiro=!!"]) {
      const hop = partnerLinkRedirect(new URL(u))!;
      expect(hop.origin).toBe("https://loja.test");
      expect(hop.searchParams.get("para")).toBeNull();
    }
  });
});

describe("r250 B-4: link de anúncio (longo) não perde a página nem a campanha", () => {
  const ad = `/p/fita-led?utm_source=instagram&utm_medium=cpc&utm_campaign=${"natal-".repeat(20)}&fbclid=${"Iw".repeat(120)}&gclid=${"Cj".repeat(80)}`;
  it("acima de 576 caracteres com utm, fbclid e gclid: volta para a MESMA página com a campanha inteira", () => {
    expect(ad.length).toBeGreaterThan(576);
    expect(safePartnerDest(ad)).toBe(ad);
    const hop = partnerLinkRedirect(new URL(`https://loja.test${ad}&parceiro=rgbtech`))!;
    expect(hop.searchParams.get("para")).toBe(ad);
  });
  it("longo demais para o cabeçalho do redirecionamento: perde só os parâmetros, nunca a página", () => {
    expect(safePartnerDest(`/p/fita-led?x=${"a".repeat(5_000)}`)).toBe("/p/fita-led");
    expect(safePartnerDest(`/p/fita-led?x=${"%C3%A9".repeat(400)}`)).toBe("/p/fita-led");       // o que conta é o tamanho já codificado
  });
  it("r250-b N-2: o teto do destino codificado é 1.500 (folga para os cabeçalhos no nginx)", () => {
    const at = (n: number) => `/p/fita-led?x=${"a".repeat(n)}`;
    const base = encodeURIComponent(at(0)).length;
    expect(safePartnerDest(at(1_500 - base))).toBe(at(1_500 - base));
    expect(safePartnerDest(at(1_501 - base))).toBe("/p/fita-led");
    expect(encodeURIComponent(safePartnerDest(`/${"%C3%A9/".repeat(71)}`)).length).toBeLessThanOrEqual(1_500);   // só o caminho também cabe
  });
  it("continua fechado para fora da loja quando é longo", () => {
    for (const bad of ["//mal.example", "/x/..//mal.example", "/%2e//mal.example", "https://mal.example/", "/\\mal.example", "/admin/pedidos", "/x/../admin", "/api/x", "/parceiro/outro"])
      for (const n of [1_000, 5_000]) expect(safePartnerDest(`${bad}?x=${"a".repeat(n)}`), bad).toBe("/");
    expect(safePartnerDest(`/${"a".repeat(600)}?x=1`)).toBe("/");
  });
});

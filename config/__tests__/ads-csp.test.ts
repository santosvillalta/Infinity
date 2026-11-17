/**
 * CSP e a medição do Google Ads (R-220): só os endereços do Google ESTRITAMENTE necessários (lista do guia "Use Tag Manager with a Content
 * Security Policy", seção Google Ads), só nas páginas da LOJA; o painel e o resto da política ficam como estavam.
 */
import { describe, expect, it } from "vitest";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import nextConfig from "../../next.config";
import { buildSecurityHeaders } from "../security-headers";

type Rule = { source: string; headers: { key: string; value: string }[] };
const cspFor = async (path: string) => ((await nextConfig.headers!()) as Rule[])
  .filter((r) => r.headers.some((h) => h.key === "Content-Security-Policy") && getPathMatch(r.source, { strict: true })(path) !== false)
  .map((r) => r.headers.find((h) => h.key === "Content-Security-Policy")!.value);
const directive = (csp: string, name: string) => (csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "").split(" ").slice(1);
const base = { siteUrl: "https://loja.dominio-real.com.br", s3PublicUrl: "https://cdn.dominio-real.com.br/x" };
const cspOf = (o: Parameters<typeof buildSecurityHeaders>[0]) => buildSecurityHeaders(o).find((h) => h.key === "Content-Security-Policy")!.value;

const SCRIPT = ["https://www.googletagmanager.com", "https://www.googleadservices.com", "https://www.google.com"];
const IMG = ["https://www.googletagmanager.com", "https://www.googleadservices.com", "https://googleads.g.doubleclick.net", "https://pagead2.googlesyndication.com", "https://www.google.com", "https://www.google.com.br"];
const CONNECT = [...IMG, "https://ad.doubleclick.net"];
const FRAME = ["https://www.googletagmanager.com"];

describe("buildSecurityHeaders: googleAds", () => {
  it("padrão (sem a opção): nenhum endereço do Google em nenhuma diretiva", () => {
    expect(cspOf(base)).not.toMatch(/google|doubleclick|googlesyndication/);
  });
  it("com a opção: acrescenta EXATAMENTE a lista do Google nas 4 diretivas — e só nelas", () => {
    const off = cspOf(base), on = cspOf({ ...base, googleAds: true });
    for (const [d, extra] of [["script-src", SCRIPT], ["img-src", IMG], ["connect-src", CONNECT], ["frame-src", FRAME]] as const) {
      const antes = directive(off, d), depois = directive(on, d);
      expect(depois.filter((x) => !antes.includes(x)).sort(), d).toEqual([...extra].sort());
      expect(antes.every((x) => depois.includes(x)), `${d}: nada do que existia foi removido`).toBe(true);
    }
    // as outras diretivas ficam IGUAIS (nada de afrouxar default-src, style-src, form-action, frame-ancestors, object-src…)
    const tira = (csp: string) => csp.split("; ").filter((d) => !/^(script-src|img-src|connect-src|frame-src) /.test(d)).join("; ");
    expect(tira(on)).toBe(tira(off));
    expect(on).toContain("frame-ancestors 'none'"); expect(on).toContain("object-src 'none'"); expect(on).toContain("default-src 'self'");
  });
  it("sem curinga de domínio do Google (nada de *.google.com) e sem 'unsafe-eval' em produção", () => {
    const on = cspOf({ ...base, googleAds: true, isDev: false });
    expect(on).not.toMatch(/\*\.google|\*\.doubleclick|\*\.googleadservices|\*\.googletagmanager/);
    expect(on).not.toContain("unsafe-eval");
  });
});

describe("next.config: Google só na loja, nunca no painel", () => {
  it("checkout e API: SEM nenhum endereço do Google (uma CSP por resposta) — revisão do #233, A-2", async () => {
    for (const p of ["/checkout", "/checkout/pagamento", "/api/health", "/api/webhooks/mercadopago"]) {
      const csp = await cspFor(p);
      expect(csp, p).toHaveLength(1);
      expect(csp[0], p).not.toMatch(/google|doubleclick|googlesyndication/);
      expect(csp[0], p).toContain("https://sdk.mercadopago.com");   // o pagamento continua intacto
    }
  });
  it("loja e página do pedido: com o Google (uma CSP por resposta)", async () => {
    for (const p of ["/", "/p/produto", "/c/fitas", "/carrinho", "/pedido/abc", "/institucional/privacidade", "/checkoutx"]) {
      const csp = await cspFor(p);
      expect(csp, p).toHaveLength(1);
      expect(directive(csp[0], "script-src"), p).toContain("https://www.googletagmanager.com");
    }
  });
  it("painel: sem NENHUM endereço do Google", async () => {
    for (const p of ["/admin", "/admin/integracoes", "/admin/trabalhos"]) {
      const csp = await cspFor(p);
      expect(csp, p).toHaveLength(1);
      expect(csp[0], p).not.toMatch(/google|doubleclick|googlesyndication/);
    }
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { env } from "@config/env";
import { escapeHtml, publicBaseUrl, renderEmail, supportTemplates } from "../templates";

const ctx = { number: "42", category: "delivery", orderNumber: "108", link: `${env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "")}/minha-conta/suporte/42` };
afterEach(() => vi.unstubAllEnvs());

describe("templates transacionais", () => {
  it("tudo escapado; texto simples + HTML só com a imagem da marca; link da conta (só do próprio site)", () => {
    const site = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
    const e = renderEmail({ subject: "s", title: "<b>x</b>", paragraphs: ["a & b", "\"c\""], cta: { label: "Ver", href: `${site}/a?b=1&c=2` } });
    expect(e.html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(e.html).toContain("a &amp; b");
    expect(e.html).toContain(`${site}/a?b=1&amp;c=2`);
    expect(e.html).not.toMatch(/<script/);
    expect(e.html.match(/<img\b/g) ?? []).toHaveLength(1);                // só a marca da loja (identidade visual dos e-mails)
    expect(e.text).toContain(`Ver: ${site}/a?b=1&c=2`);
    expect(escapeHtml(`'"<>&`)).toBe("&#39;&quot;&lt;&gt;&amp;");
    // endereço de fora não vira botão (nem no texto)
    const fora = renderEmail({ subject: "s", title: "t", paragraphs: ["a"], cta: { label: "Ver", href: "https://loja.example/a?b=1&c=2" } });
    expect(fora.html).not.toContain("loja.example");
    expect(fora.text).not.toContain("loja.example");
  });

  it("identidade da marca na API antiga (renderEmail sem marca explícita): faixa RGB, escuro, 600 px, versão texto", () => {
    const e = renderEmail({ subject: "s", title: "Título", paragraphs: ["Olá"] });
    for (const c of ["#ff3355", "#1fe07a", "#2d6bff", "prefers-color-scheme: dark", "max-width:600px", "Infinity"]) expect(e.html, c).toContain(c);
    expect(e.text).toContain("Título");
  });

  it("atendimento: contexto mínimo (nº, assunto, pedido, link) — nunca o corpo da conversa", () => {
    const r = supportTemplates.support_reply({ ...ctx, resolved: false });
    expect(r.subject).toBe("Nova resposta no atendimento #42");
    expect(r.text).toContain("entrega do pedido #108");
    expect(r.text).toContain(ctx.link);
    expect(supportTemplates.support_reply({ ...ctx, resolved: true }).text).toMatch(/resolvido/);
    expect(supportTemplates.support_case_resolved(ctx).subject).toBe("Atendimento #42 resolvido");
    expect(supportTemplates.support_case_created({ ...ctx, orderNumber: null }).text).toContain("sobre entrega.");
  });

  it("link público: em PRODUÇÃO, localhost não vira link (entrega falha com código); prévia pode", () => {
    expect(publicBaseUrl()).toMatch(/^http/);
    vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("APP_ENV", "");
    expect(publicBaseUrl()).toBeNull();                 // env de teste aponta para localhost
    vi.stubEnv("APP_ENV", "e2e");
    expect(publicBaseUrl()).toMatch(/localhost/);
  });
});

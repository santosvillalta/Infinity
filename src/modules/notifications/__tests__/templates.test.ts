import { afterEach, describe, expect, it, vi } from "vitest";
import { escapeHtml, publicBaseUrl, renderEmail, supportTemplates } from "../templates";

const ctx = { number: "42", category: "delivery", orderNumber: "108", link: "http://localhost:3300/minha-conta/suporte/42" };
afterEach(() => vi.unstubAllEnvs());

describe("templates transacionais", () => {
  it("tudo escapado; texto simples + HTML sem imagem; link da conta", () => {
    const e = renderEmail({ subject: "s", title: "<b>x</b>", paragraphs: ["a & b", "\"c\""], cta: { label: "Ver", href: "https://loja.example/a?b=1&c=2" } });
    expect(e.html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(e.html).toContain("a &amp; b");
    expect(e.html).toContain("https://loja.example/a?b=1&amp;c=2");
    expect(e.html).not.toMatch(/<img|<script/);
    expect(e.text).toContain("Ver: https://loja.example/a?b=1&c=2");
    expect(escapeHtml(`'"<>&`)).toBe("&#39;&quot;&lt;&gt;&amp;");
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

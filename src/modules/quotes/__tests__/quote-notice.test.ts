/**
 * B-10 — aviso de "orçamento pronto/atualizado" (decisão do dono, 11/10): textos e link PUROS. O aviso nunca leva valores
 * nem token; o link leva à consulta que pede o código no mesmo e-mail (SEC-01B). Ver docs/03-funcionalidades/B-10_AVISO_ORCAMENTO_PRONTO.md.
 */
import { describe, expect, it } from "vitest";
import { buildBrand } from "@/modules/notifications/email-layout";
import { customerWhatsappDigits, maskEmail, quoteNoticeEmail, quoteNoticeLink, quoteWhatsappNotice } from "../quote-notice";

const SITE = "https://loja.exemplo.com";
const brand = buildBrand({}, SITE);              // os links do e-mail só valem se forem do PRÓPRIO site
const validade = new Date("2026-10-20T02:59:00.000Z");   // 19/10/2026 23:59 no fuso da loja

describe("e-mail do aviso", () => {
  it("link: a consulta do orçamento pelo número, sem token", () => {
    expect(quoteNoticeLink(SITE, "1234")).toBe("https://loja.exemplo.com/orcamento?numero=1234");
    expect(quoteNoticeLink(`${SITE}/`, "1234")).toBe("https://loja.exemplo.com/orcamento?numero=1234");
  });

  it("primeiro envio: \"está pronto\", com número, validade no fuso da loja, link e o código; nenhum valor", () => {
    const m = quoteNoticeEmail({ number: "1234", validUntil: validade, updated: false, link: quoteNoticeLink(SITE, "1234"), storeName: "Infinity Technology", brand });
    expect(m.subject).toBe("Seu orçamento 1234 está pronto");
    for (const body of [m.text, m.html]) {
      expect(body).toContain("https://loja.exemplo.com/orcamento?numero=1234");
      expect(body).toContain("19/10/2026");
      expect(body).toMatch(/código/);
      expect(body).not.toMatch(/R\$|\d+,\d{2}/);                        // nenhum valor
    }
    expect(m.text).not.toMatch(/atualizado|mudar/i);
  });

  it("reenvio: \"foi atualizado\" e pede para conferir a versão atual antes de aprovar", () => {
    const m = quoteNoticeEmail({ number: "1234", validUntil: validade, updated: true, link: quoteNoticeLink(SITE, "1234"), storeName: "Infinity Technology", brand });
    expect(m.subject).toBe("Seu orçamento 1234 foi atualizado");
    expect(m.text).toMatch(/confira a versão atual antes de aprovar/);
    expect(m.text).not.toMatch(/R\$/);
  });

  it("revisão do PR #55 (BAIXA-2): a página PODE pedir o código — quem tem conta com e-mail comprovado não recebe o pedido", () => {
    for (const updated of [false, true]) {
      const m = quoteNoticeEmail({ number: "1234", validUntil: validade, updated, link: quoteNoticeLink(SITE, "1234"), storeName: "Infinity Technology", brand });
      for (const body of [m.text, m.html]) {
        expect(body).toContain("a página pode pedir um código");
        expect(body).not.toContain("vai pedir");
      }
    }
  });

  it("html escapa o nome da loja (vem das configurações)", () => {
    const m = quoteNoticeEmail({ number: "1", validUntil: validade, updated: false, link: quoteNoticeLink(SITE, "1"), storeName: "A&B <Loja>", brand });
    expect(m.html).toContain("A&amp;B &lt;Loja&gt;");
    expect(m.html).not.toContain("<Loja>");
  });
});

describe("WhatsApp do cliente", () => {
  it("número brasileiro: com ou sem 55, com máscara → 55 + DDD + número", () => {
    for (const p of ["11955556666", "(11) 95555-6666", "+55 11 95555-6666", "5511955556666", "1133334444", "551133334444"]) {
      expect(customerWhatsappDigits(p), p).toMatch(/^55\d{10,11}$/);
    }
    expect(customerWhatsappDigits("(11) 95555-6666")).toBe("5511955556666");
  });

  it("número que não vira telefone brasileiro → sem link", () => {
    for (const p of ["123", "", "abc", "0011955556666", "+1 415 555 0100", "119555566661234"]) expect(customerWhatsappDigits(p), p).toBeNull();
  });

  it("mensagem pronta: primeiro nome, número do orçamento, link e o código (com o e-mail mascarado); nenhum valor; link wa.me codificado", () => {
    const w = quoteWhatsappNotice({ name: "Maria Souza", phone: "(11) 95555-6666", email: "maria.souza@exemplo.com", number: "1234", updated: false, link: quoteNoticeLink(SITE, "1234"), storeName: "Infinity Technology" });
    expect(w.text).toBe("Olá, Maria! Seu orçamento nº 1234 da Infinity Technology está pronto. Para ver os valores e aprovar, acesse https://loja.exemplo.com/orcamento?numero=1234 e confirme com o código que enviaremos para o seu e-mail (m***@exemplo.com).");
    expect(w.href).toBe(`https://wa.me/5511955556666?text=${encodeURIComponent(w.text)}`);
    expect(w.text).not.toMatch(/R\$/);
    const u = quoteWhatsappNotice({ name: "Maria Souza", phone: "(11) 95555-6666", email: "maria.souza@exemplo.com", number: "1234", updated: true, link: quoteNoticeLink(SITE, "1234"), storeName: "Infinity Technology" });
    expect(u.text).toContain("foi atualizado");
  });

  it("telefone inválido → sem href (o painel mostra o aviso)", () => {
    expect(quoteWhatsappNotice({ name: "Maria", phone: "123", email: "maria@exemplo.com", number: "1", updated: false, link: quoteNoticeLink(SITE, "1"), storeName: "X" }).href).toBeNull();
  });
});

describe("revisão do PR #55 — mitigação C1 do e-mail digitado errado (decisão do dono, R-111)", () => {
  it("máscara do e-mail: primeira letra, *** e o domínio inteiro (um erro no domínio fica visível); sem @ válido → null", () => {
    expect(maskEmail("joao.silva@exemplo.com")).toBe("j***@exemplo.com");
    expect(maskEmail("a@exemplo.com")).toBe("a***@exemplo.com");
    expect(maskEmail("  Maria@Exemplo.com ")).toBe("M***@Exemplo.com");
    for (const bad of ["", "sem-arroba", "@exemplo.com", "joao@", "a@b@exemplo.com"]) expect(maskEmail(bad), bad).toBeNull();
  });

  it("WhatsApp: a mensagem cita o e-mail MASCARADO, para o cliente notar o erro; o endereço completo nunca vai na mensagem nem no link", () => {
    const w = quoteWhatsappNotice({ name: "Maria Souza", phone: "(11) 95555-6666", email: "maria.souza@exemplo.com", number: "1234", updated: true, link: quoteNoticeLink(SITE, "1234"), storeName: "Infinity Technology" });
    expect(w.text).toContain("enviaremos para o seu e-mail (m***@exemplo.com)");
    expect(w.text).not.toContain("maria.souza");
    expect(decodeURIComponent(w.href!)).not.toContain("maria.souza");
    const sem = quoteWhatsappNotice({ name: "Maria", phone: "(11) 95555-6666", email: "invalido", number: "1", updated: false, link: quoteNoticeLink(SITE, "1"), storeName: "X" });
    expect(sem.text).toMatch(/para o seu e-mail\.$/);
  });
});

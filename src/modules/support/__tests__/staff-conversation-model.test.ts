/**
 * "Falar com o cliente" — partes PURAS (docs/03-funcionalidades/FALAR_COM_O_CLIENTE.md): a regra do aviso por e-mail (§3) e o
 * e-mail por vínculo, SEMPRE sem o texto da mensagem (§2).
 */
import { describe, expect, it } from "vitest";
import { env } from "@config/env";
import { staffConversationSubject, staffNoticeDecision } from "../support-model";
import { staffConversationEmail } from "@/modules/notifications/templates";

// o layout único só liga endereço DO PRÓPRIO SITE (env): o teste usa o mesmo, nunca um domínio fixo
const SITE = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
const T0 = new Date("2026-10-12T12:00:00Z");
const h = (n: number) => new Date(T0.getTime() + n * 3_600_000);
const decide = (p: Partial<Parameters<typeof staffNoticeDecision>[0]>) =>
  staffNoticeDecision({ lastNoticeAt: T0, lastCustomerMessageAt: null, customerLastReadAt: null, now: h(1), ...p });

describe("aviso por e-mail da conversa iniciada pela loja (§3)", () => {
  it("primeira mensagem da equipe → avisa", () => {
    expect(decide({ lastNoticeAt: null })).toEqual({ notify: true, reason: "first" });
  });
  it("mensagens em sequência, cliente não viu nem respondeu, menos de 12 h → não avisa; 12 h ou mais → avisa", () => {
    expect(decide({ now: h(1) })).toEqual({ notify: false, reason: "within_gap" });
    expect(decide({ now: new Date(h(12).getTime() - 1000) })).toEqual({ notify: false, reason: "within_gap" });
    expect(decide({ now: h(12) })).toEqual({ notify: true, reason: "unseen_after_gap" });
    expect(decide({ now: h(30) })).toEqual({ notify: true, reason: "unseen_after_gap" });
  });
  it("cliente RESPONDEU depois do último aviso → a contagem recomeça (avisa, mesmo antes de 12 h)", () => {
    expect(decide({ lastCustomerMessageAt: h(0.5), now: h(1) })).toEqual({ notify: true, reason: "customer_replied" });
    expect(decide({ lastCustomerMessageAt: new Date(T0.getTime() - 60_000), now: h(1) })).toEqual({ notify: false, reason: "within_gap" });   // resposta ANTES do aviso não conta
  });
  it("cliente VIU a conversa depois do último aviso e não respondeu → não avisa, nem depois de 12 h (leitura literal; ponto para o dono)", () => {
    expect(decide({ customerLastReadAt: h(0.5), now: h(1) })).toEqual({ notify: false, reason: "within_gap" });
    expect(decide({ customerLastReadAt: h(0.5), now: h(13) })).toEqual({ notify: false, reason: "seen" });
    expect(decide({ customerLastReadAt: new Date(T0.getTime() - 60_000), now: h(13) })).toEqual({ notify: true, reason: "unseen_after_gap" });   // leitura antiga não conta
  });
});

describe("assunto do caso e e-mail por vínculo — SEM o texto da mensagem (§2)", () => {
  it("assunto gerado no servidor", () => {
    expect(staffConversationSubject("quote", "3")).toBe("Orçamento #3");
    expect(staffConversationSubject("order", "8")).toBe("Pedido #8");
  });
  it("orçamento sem conta: assunto, texto do dono, link da consulta e o aviso do código", () => {
    const m = staffConversationEmail({ kind: "quote", number: "3", link: `${SITE}/orcamento?numero=3`, viaCode: true });
    expect(m.subject).toBe("Mensagem da equipe sobre o seu orçamento nº 3");
    expect(m.text).toContain("A equipe que está preparando o seu orçamento nº 3 precisa de mais algumas informações. Toque para ver a mensagem e responder.");
    expect(m.text).toContain(`${SITE}/orcamento?numero=3`);
    expect(m.text).toMatch(/código/);
    expect(m.text).not.toMatch(/use a sua conta/);
    expect(m.html).toContain(`href="${SITE}/orcamento?numero=3"`);
  });
  it("pedido com conta: assunto e link do Atendimento da conta, sem falar em código", () => {
    const m = staffConversationEmail({ kind: "order", number: "8", link: `${SITE}/minha-conta/suporte/21`, viaCode: false });
    expect(m.subject).toBe("Mensagem da equipe sobre o seu pedido nº 8");
    expect(m.text).toContain("A equipe da Infinity enviou uma mensagem sobre o seu pedido nº 8. Toque para ver a mensagem e responder.");
    expect(m.text).toContain(`${SITE}/minha-conta/suporte/21`);
    expect(m.text).not.toMatch(/código/);
  });
  it("o template não recebe o texto da mensagem (não há parâmetro para isso)", () => {
    const m = staffConversationEmail({ kind: "quote", number: "3", link: `${SITE}/orcamento?numero=3`, viaCode: true, ...({ message: "SEGREDO-DA-MENSAGEM" } as object) });
    expect(`${m.subject}${m.text}${m.html}`).not.toContain("SEGREDO-DA-MENSAGEM");
  });
});

import { describe, expect, it } from "vitest";
import { cleanMessage, hasUnread, onCustomerMessage, onStaffReply, shouldNotifyCustomer, snippet, subjectFor } from "../support-model";
import { canSupportTransition, SUPPORT_CATEGORIES, SUPPORT_CATEGORY_CODES, SUPPORT_STATUS_ADMIN, SUPPORT_STATUS_PUBLIC, SUPPORT_STATUSES, SUPPORT_TRANSITIONS } from "@config/support";
import { afterSalesConfig } from "@config/after-sales";

const t = (m: number) => new Date(Date.UTC(2026, 9, 1, 12, m));

describe("atendimento — modelo puro", () => {
  it("state machine: só transições previstas; resolvido só reabre para a equipe; nada de 'fechado'/'atrasado'", () => {
    expect(SUPPORT_STATUSES).toEqual(["waiting_staff", "waiting_customer", "resolved"]);
    expect(canSupportTransition("waiting_staff", "resolved")).toBe(true);
    expect(canSupportTransition("resolved", "waiting_staff")).toBe(true);
    expect(canSupportTransition("resolved", "waiting_customer")).toBe(false);
    expect(canSupportTransition("waiting_staff", "waiting_staff")).toBe(false);
    for (const s of SUPPORT_STATUSES) { expect(SUPPORT_TRANSITIONS[s]).toBeDefined(); expect(SUPPORT_STATUS_PUBLIC[s].label).toBeTruthy(); expect(SUPPORT_STATUS_ADMIN[s].label).toBeTruthy(); }
    expect(onCustomerMessage("resolved")).toEqual({ to: "waiting_staff", reopened: true });
    expect(onCustomerMessage("waiting_customer")).toEqual({ to: "waiting_staff", reopened: false });
    expect(onStaffReply(false)).toEqual({ to: "waiting_customer" });
    expect(onStaffReply(true)).toEqual({ to: "resolved" });
  });

  it("categorias: fonte única — ajuda do pedido deriva daqui; códigos válidos", () => {
    expect(afterSalesConfig.supportTopics.map((x) => x.code)).toEqual(SUPPORT_CATEGORIES.filter((c) => c.orderContext).map((c) => c.code));
    expect(SUPPORT_CATEGORY_CODES).toContain("maintenance");
    expect(afterSalesConfig.supportTopics.map((x) => x.code)).not.toContain("maintenance");
    expect(subjectFor("delivery", "123")).toBe("Entrega · Pedido #123");
    expect(subjectFor("return", "123", true)).toBe("Devolução do pedido #123");
    expect(subjectFor("maintenance", null)).toBe("Manutenção de painel");
    expect(subjectFor("inexistente", null)).toBe("Outro assunto");
  });

  it("não lida: só quando o OUTRO lado escreveu depois da última leitura", () => {
    expect(hasUnread(null, null)).toBe(false);
    expect(hasUnread(t(1), null)).toBe(true);
    expect(hasUnread(t(1), t(2))).toBe(false);
    expect(hasUnread(t(3), t(2))).toBe(true);
    expect(hasUnread(t(2), t(2))).toBe(false);
  });

  it("decisão de e-mail: primeiro aviso sempre; próximo só se o cliente leu depois do aviso anterior", () => {
    expect(shouldNotifyCustomer(null, null)).toBe(true);
    expect(shouldNotifyCustomer(t(1), null)).toBe(false);
    expect(shouldNotifyCustomer(t(1), t(0))).toBe(false);
    expect(shouldNotifyCustomer(t(1), t(2))).toBe(true);
  });

  it("texto seguro: controles/bidi/zero-width fora, HTML fica como TEXTO, limites", () => {
    expect(cleanMessage("  <script>alert(1)</script>  ")).toBe("<script>alert(1)</script>");
    expect(cleanMessage("a‮b​c\u0007d")).toBe("abcd");
    expect(cleanMessage("linha 1\r\nlinha 2\n\n\n\n\n\nfim")).toBe("linha 1\nlinha 2\n\n\nfim");
    expect(cleanMessage("x")).toBeNull();
    expect(cleanMessage("   ")).toBeNull();
    expect(cleanMessage("a".repeat(4001))).toBeNull();
    expect(cleanMessage(123)).toBeNull();
    expect(snippet("olá\n\nmundo  " + "x".repeat(200), 20)).toMatch(/^olá mundo x+…$/);
  });
});

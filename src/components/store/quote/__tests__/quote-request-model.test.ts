import { describe, expect, it } from "vitest";
import { quoteRequestLimits as L } from "@config/quotes";
import { quoteRequestSchema } from "@/modules/quotes/quotes.service";
import { buildQuotePayload, composeMessage, MAX_PROBLEM_CHARS, messageOverflow, messageOverflowError, REPAIR_HEADER, toggleCondition, quoteWhatsappHref, canAddItem, cleanQuantity, contactErrors, emptyContact, itemErrors, newItem, parseQuantity, stepForQuoteField, stepQuantity, type QuoteDraft } from "../quote-request-model";

const offerId = "11111111-1111-4111-8111-111111111111";
const contact = { name: "Cliente Teste", email: "cliente@exemplo.com", phone: "(11) 98888-7777", company: "", zip: "" };

describe("pedido de orçamento guiado — modelo", () => {
  it("quantidade: só inteiros de 1 ao limite do service; − e + nunca saem da faixa", () => {
    expect(parseQuantity("20")).toBe(20);
    expect(parseQuantity("0")).toBeNull();
    expect(parseQuantity("")).toBeNull();
    expect(parseQuantity(String(L.maxQuantity + 1))).toBeNull();
    expect(cleanQuantity("0012a")).toBe("12");
    expect(cleanQuantity("99999999")).toBe("9999999");
    expect(stepQuantity("1", -1)).toBe("1");
    expect(stepQuantity("", 1)).toBe("2");
    expect(stepQuantity(String(L.maxQuantity), 1)).toBe(String(L.maxQuantity));
  });

  it("item livre exige descrição; produto do catálogo não", () => {
    const livre = { ...newItem("a"), description: "x" };
    const produto = { ...newItem("b"), offerId, offerLabel: "Módulo (P3.9)" };
    const e = itemErrors([livre, produto]);
    expect(e.a?.description).toBeTruthy();
    expect(e.b).toBeUndefined();
    expect(itemErrors([{ ...livre, description: "Módulo P3.9", quantity: "0" }]).a?.quantity).toBeTruthy();
  });

  it("limite de itens vem da configuração", () => {
    expect(canAddItem(Array.from({ length: L.maxItems - 1 }, (_, i) => newItem(String(i))))).toBe(true);
    expect(canAddItem(Array.from({ length: L.maxItems }, (_, i) => newItem(String(i))))).toBe(false);
  });

  it("contato: mesmas regras do schema; empresa e CEP opcionais", () => {
    expect(contactErrors(contact)).toEqual({});
    const e = contactErrors({ ...emptyContact, zip: "123" });
    expect(Object.keys(e).sort()).toEqual(["email", "name", "phone", "zip"]);
    expect(contactErrors({ ...contact, zip: "01310-100" })).toEqual({});
  });

  it("payload aceito pelo schema do service, com vários itens e sem preço", () => {
    const d: QuoteDraft = { items: [{ ...newItem("a"), offerId, offerLabel: "X", quantity: "3" }, { ...newItem("b"), description: " Fonte 5 V 40 A ", quantity: "1.000" }],
      message: "  prazo: 30 dias ", contact: { ...contact, company: " ACME ", zip: "01310-100" } };
    const p = buildQuotePayload(d);
    expect(JSON.stringify(p)).not.toMatch(/price|cents/i);
    const parsed = quoteRequestSchema.parse({ ...p, idempotencyKey: "22222222-2222-4222-8222-222222222222" });
    expect(parsed.items).toEqual([{ offerId, quantity: 3 }, { description: "Fonte 5 V 40 A", quantity: 1000 }]);
    expect(parsed.zip).toBe("01310100");
    expect(parsed.company).toBe("ACME");
    expect(parsed.message).toBe("prazo: 30 dias");
  });

  it("erro do servidor leva à etapa certa", () => {
    expect(stepForQuoteField("items")).toBe(1);
    expect(stepForQuoteField("email")).toBe(2);
    expect(stepForQuoteField(undefined)).toBeNull();
  });

  it("WhatsApp: mensagem genérica, sem dados do cliente nem número do pedido", () => {
    const href = quoteWhatsappHref("https://wa.me/5511900000000");
    expect(href).toBe("https://wa.me/5511900000000?text=Ol%C3%A1!%20Gostaria%20de%20falar%20sobre%20um%20or%C3%A7amento.");
    expect(decodeURIComponent(href)).not.toMatch(/@|#\d|\d{8,}.*\d{8,}/);
  });

  it("conserto: condições exclusivas; relato identificado por posição, quantidade e descrição exata; texto livre intacto", () => {
    expect(toggleCondition(["ic_damaged"], "trace_broken")).toEqual(["ic_damaged", "trace_broken"]);
    expect(toggleCondition(["ic_damaged"], "unknown")).toEqual(["unknown"]);
    expect(toggleCondition(["unknown"], "ic_damaged")).toEqual(["ic_damaged"]);
    expect(toggleCondition([], "inventado")).toEqual([]);
    const items = [{ ...newItem("a"), offerId, offerLabel: "X", problem: "ignorado (item do catálogo)" },
      { ...newItem("b"), description: "Módulo P3.9", quantity: "12", problem: " apagou ", conditions: ["ic_damaged", "pixels_dark"] },
      { ...newItem("c"), description: "Fonte" },
      { ...newItem("d"), description: "Placa receptora", conditions: ["trace_broken"] }];
    expect(composeMessage({ items, message: "" })).toBe(`${REPAIR_HEADER}
• Item 2 — 12× Módulo P3.9
O que está acontecendo: apagou
Condições informadas: CI danificado, Pixels/LEDs apagados ou queimados
• Item 4 — 1× Placa receptora
Condições informadas: Trilha rompida ou danificada`);
    expect(composeMessage({ items: [items[2]!], message: " oi\n  linha 2 " })).toBe("oi\n  linha 2");
    const p = buildQuotePayload({ items, message: "Prazo 30 dias", contact });
    expect(p.items[1]).toEqual({ description: "Módulo P3.9", quantity: 12 });
    expect(p.message!.startsWith(`Prazo 30 dias\n\n${REPAIR_HEADER}`)).toBe(true);
    // remover um item: o relato dele sai junto e a posição dos outros acompanha a lista atual
    expect(composeMessage({ items: [items[3]!, items[1]!], message: "" })).toMatch(/• Item 1 — 1× Placa receptora[\s\S]*• Item 2 — 12× Módulo P3\.9/);
  });

  it("limite do servidor: nada é cortado; o excesso é medido e impede o envio", () => {
    const longo = (n: number) => "x".repeat(n);
    const items = Array.from({ length: 4 }, (_, k) => ({ ...newItem(`i${k}`), description: `Módulo ${k + 1}`, problem: longo(MAX_PROBLEM_CHARS), conditions: ["ic_damaged"] }));
    const d = { items, message: longo(200) };
    const total = composeMessage(d).length;
    expect(total).toBeGreaterThan(L.maxMessageChars);
    expect(messageOverflow(d)).toBe(total - L.maxMessageChars);
    expect(messageOverflowError(messageOverflow(d))).toMatch(/nada foi apagado/);
    expect(() => quoteRequestSchema.parse({ ...buildQuotePayload({ ...d, contact }) })).toThrow();   // o servidor também recusa
    const cabe = { items: items.slice(0, 2), message: longo(100) };
    expect(messageOverflow(cabe)).toBe(0);
    expect(quoteRequestSchema.parse(buildQuotePayload({ ...cabe, contact })).message).toBe(composeMessage(cabe));
  });

  it("mesma descrição em dois itens com relato: bloqueia (relato poderia ir para o item errado)", () => {
    const a = { ...newItem("a"), description: "Módulo P3.9", problem: "apagou" };
    const b = { ...newItem("b"), description: "  módulo   p3.9 " };
    const e = itemErrors([a, b]);
    expect(e.a?.description).toMatch(/mesma descrição/);
    expect(e.b?.description).toMatch(/mesma descrição/);
    expect(itemErrors([{ ...a, problem: "" }, b])).toEqual({});                       // sem relato: não há ambiguidade
    expect(itemErrors([a, { ...b, description: "Módulo P3.9 (2)" }])).toEqual({});
  });
});

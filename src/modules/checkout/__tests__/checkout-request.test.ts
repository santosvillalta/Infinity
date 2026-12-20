import { describe, expect, it } from "vitest";
import {
  addressErrors, changedPriceOfferIds, checkoutRequestSchema, contactErrors, emptyAddress, formatDocument, formatPhone, stepForField, toCheckoutInput,
} from "../checkout-request";

const OFFER = "5b1f0c1e-0000-4000-8000-000000000001";
const valid = {
  contact: { name: "Cliente Teste", email: "c@exemplo.com", phone: "(11) 99999-0000", document: "" },
  address: { zip: "04567-000", street: "Rua A", number: "10", complement: "", district: "Centro", city: "São Paulo", state: "SP", recipient: "" },
  shippingOptionId: "internal_table:table", paymentMethod: "pix", notes: "", idempotencyKey: "5b1f0c1e-0000-4000-8000-00000000abcd",
  expected: { totalCents: 12450, shippingCents: 2500, lines: [{ offerId: OFFER, quantity: 2, unitPriceCents: 4975 }] },
};

describe("24B.1 — fronteira do checkout", () => {
  it("aceita a requisição da tela e converte para a entrada do serviço (opcionais vazios viram null)", () => {
    const r = checkoutRequestSchema.parse(valid);
    const input = toCheckoutInput(r);
    expect(input).toMatchObject({ name: "Cliente Teste", document: null, notes: null, shippingOptionId: "internal_table:table" });
    expect(input.address).toMatchObject({ complement: null, recipient: null, zip: "04567-000" });
    expect(input).not.toHaveProperty("paymentMethod");   // preferência de pagamento não entra no pedido
  });

  it("mass assignment: qualquer campo extra (preço, status, cliente, desconto) recusa a requisição inteira", () => {
    for (const extra of [{ totalCents: 1 }, { status: "paid" }, { customerId: OFFER }, { discountCents: 999 }]) {
      expect(checkoutRequestSchema.safeParse({ ...valid, ...extra }).success).toBe(false);
    }
    expect(checkoutRequestSchema.safeParse({ ...valid, contact: { ...valid.contact, isAdmin: true } }).success).toBe(false);
    expect(checkoutRequestSchema.safeParse({ ...valid, address: { ...valid.address, lat: 1 } }).success).toBe(false);
    expect(checkoutRequestSchema.safeParse({ ...valid, expected: { ...valid.expected, lines: [{ ...valid.expected.lines[0], costCents: 1 }] } }).success).toBe(false);
  });

  it("recusa método de pagamento fora da lista, chave de idempotência inválida e valores negativos/fracionados", () => {
    expect(checkoutRequestSchema.safeParse({ ...valid, paymentMethod: "credit_card" }).success).toBe(false);
    expect(checkoutRequestSchema.safeParse({ ...valid, idempotencyKey: "123" }).success).toBe(false);
    expect(checkoutRequestSchema.safeParse({ ...valid, expected: { ...valid.expected, totalCents: -1 } }).success).toBe(false);
    expect(checkoutRequestSchema.safeParse({ ...valid, expected: { ...valid.expected, lines: [{ ...valid.expected.lines[0], quantity: 1.5 }] } }).success).toBe(false);
    expect(checkoutRequestSchema.safeParse({ ...valid, contact: { ...valid.contact, name: "x".repeat(121) } }).success).toBe(false);
  });

  it("validação de conveniência por campo, com mensagens em português (o servidor revalida)", () => {
    expect(contactErrors({ name: "Al", email: "x@", phone: "1199", document: "123" })).toEqual({
      name: "Informe o nome completo.", email: "Informe um e-mail válido.", phone: "Informe um telefone com DDD.", document: "CPF tem 11 dígitos e CNPJ tem 14." });
    expect(contactErrors(valid.contact)).toEqual({});
    expect(contactErrors({ ...valid.contact, document: "123.456.789-01" })).toEqual({});
    const e = addressErrors({ ...emptyAddress, zip: "0456", state: "S" });
    expect(Object.keys(e).sort()).toEqual(["city", "district", "number", "state", "street", "zip"]);
    expect(addressErrors(valid.address)).toEqual({});
  });

  it("erro do servidor leva à etapa certa", () => {
    expect(stepForField("email")).toBe(1);
    expect(stepForField("zip")).toBe(2); expect(stepForField("shipping")).toBe(2);
    expect(stepForField("payment")).toBe(3);
    expect(stepForField("price")).toBe(4); expect(stepForField(null)).toBe(4);
  });

  it("máscaras só visuais", () => {
    expect(formatPhone("11999990000")).toBe("(11) 99999-0000");
    expect(formatPhone("1133334444")).toBe("(11) 3333-4444");
    expect(formatDocument("12345678901")).toBe("123.456.789-01");
    expect(formatDocument("11222333000181")).toBe("11.222.333/0001-81");
  });

  it("destaca só itens cujo preço (vindo do servidor) mudou", () => {
    expect(changedPriceOfferIds([{ offerId: "a", unitPriceCents: 100 }, { offerId: "b", unitPriceCents: 50 }], [{ offerId: "a", unitPriceCents: 120 }, { offerId: "b", unitPriceCents: 50 }, { offerId: "c", unitPriceCents: 1 }])).toEqual(["a"]);
  });

  it("dono 20/12 (maior desconto): a tela pode dizer se o desconto revisado era o do parceiro; sem parceiro o campo nem vai", () => {
    const r = checkoutRequestSchema.parse({ ...valid, expected: { ...valid.expected, partnerDiscount: true } });
    expect(toCheckoutInput(r).expected).toMatchObject({ partnerDiscount: true });
    expect(checkoutRequestSchema.safeParse({ ...valid, expected: { ...valid.expected, partnerDiscount: "sim" } }).success).toBe(false);
    expect(checkoutRequestSchema.safeParse(valid).success).toBe(true);
  });
});

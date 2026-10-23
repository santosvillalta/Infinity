/**
 * B-6 da auditoria do Google e baixa 3 da revisão do #101 (6361035142): nome com caractere invisível ou de direção (Unicode Cc/Cf: U+202E,
 * U+200B, U+2066…) faz o nome aparecer trocado no painel e no Atendimento. Recusado em TODA entrada de nome: cadastro, "Meus dados",
 * Google (testes de banco) e também no checkout e no pedido de orçamento (aqui).
 */
import { describe, expect, it } from "vitest";
import { hasControlChars } from "@/lib/text";
import { checkoutInputSchema } from "@/modules/checkout/checkout.service";
import { quoteRequestSchema } from "@/modules/quotes/quotes.service";

const BAD = ["Fulano\u202Eomlac", "Nome\u200Bzero", "Isol\u2066ado", "Marca\u200Fdireita", "Ctrl\u0007bell"];
const address = { zip: "01001-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" };

describe("nome com caractere invisível ou de direção", () => {
  it("hasControlChars pega Cc e Cf; nome comum com acento passa", () => {
    for (const n of BAD) expect(hasControlChars(n), JSON.stringify(n)).toBe(true);
    for (const n of ["José da Silva", "Ana-Lú D'Ávila", "Société Générale"]) expect(hasControlChars(n), n).toBe(false);
  });

  it("checkout recusa; nome comum passa", () => {
    const base = { email: "cliente@exemplo.com", phone: "11999990000", address, shippingOptionId: "internal_table:table" };
    for (const name of BAD) expect(checkoutInputSchema.safeParse({ ...base, name }).success, JSON.stringify(name)).toBe(false);
    expect(checkoutInputSchema.safeParse({ ...base, name: "José da Silva" }).success).toBe(true);
  });

  it("pedido de orçamento recusa; nome comum passa", () => {
    const base = { email: "cliente@exemplo.com", phone: "11999990000", items: [{ description: "Placa", quantity: 1 }] };
    for (const name of BAD) expect(quoteRequestSchema.safeParse({ ...base, name }).success, JSON.stringify(name)).toBe(false);
    expect(quoteRequestSchema.safeParse({ ...base, name: "José da Silva" }).success).toBe(true);
  });
});

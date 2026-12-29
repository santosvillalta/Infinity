/**
 * Fronteira pública do checkout em etapas (24B.1) — puro, testável e usado também no navegador
 * (validação de conveniência; a autoridade é `checkoutInputSchema` em `placeOrder`).
 *  - schema ESTRITO: campo desconhecido (preço, status, cliente, desconto…) recusa a requisição (mass assignment);
 *  - nenhum valor monetário é lido daqui para cobrar: `expected` só serve para recusar divergência;
 *  - mensagens em português, por campo, para a tela levar o cliente à etapa certa.
 */
import { z } from "zod";
import { checkoutConfig } from "@config/checkout";

export const CHECKOUT_STEPS = [
  { n: 1, key: "identification", label: "Identificação" },
  { n: 2, key: "delivery", label: "Entrega" },
  { n: 3, key: "payment", label: "Pagamento" },
  { n: 4, key: "review", label: "Revisão" },
] as const;
export type CheckoutStep = 1 | 2 | 3 | 4;

export const PAYMENT_METHODS = ["pix", "boleto"] as const;
export type PaymentChoice = (typeof PAYMENT_METHODS)[number];

export type Contact = { name: string; email: string; phone: string; document: string };
export type Address = { zip: string; street: string; number: string; complement: string; district: string; city: string; state: string; recipient: string };
export const emptyContact: Contact = { name: "", email: "", phone: "", document: "" };
export const emptyAddress: Address = { zip: "", street: "", number: "", complement: "", district: "", city: "", state: "", recipient: "" };

const digits = (v: string) => v.replace(/\D/g, "");
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Mensagem por campo (mesmas regras de `checkoutInputSchema`, mais: documento com 11 ou 14 dígitos e telefone com DDD). */
export function contactErrors(c: Contact): Partial<Record<keyof Contact, string>> {
  const e: Partial<Record<keyof Contact, string>> = {};
  if (c.name.trim().length < 3) e.name = "Informe o nome completo.";
  else if (c.name.trim().length > 120) e.name = "Nome muito longo.";
  if (!EMAIL.test(c.email.trim())) e.email = "Informe um e-mail válido.";
  const p = digits(c.phone).length; if (p < 10 || p > 13) e.phone = "Informe um telefone com DDD.";
  const d = digits(c.document).length; if (d && d !== 11 && d !== 14) e.document = "CPF tem 11 dígitos e CNPJ tem 14.";
  return e;
}
export function addressErrors(a: Address): Partial<Record<keyof Address, string>> {
  const e: Partial<Record<keyof Address, string>> = {};
  if (digits(a.zip).length !== 8) e.zip = "Informe um CEP com 8 dígitos.";
  if (a.street.trim().length < 3) e.street = "Informe a rua ou avenida.";
  if (!a.number.trim()) e.number = "Informe o número (ou \"s/n\").";
  if (a.district.trim().length < 2) e.district = "Informe o bairro.";
  if (a.city.trim().length < 2) e.city = "Informe a cidade.";
  if (!/^[A-Za-z]{2}$/.test(a.state.trim())) e.state = "Informe a UF com 2 letras.";
  if (a.complement.length > 60) e.complement = "Complemento muito longo (até 60 caracteres).";
  if (a.recipient.length > 120) e.recipient = "Nome muito longo.";
  return e;
}

/** Campo do servidor → etapa onde o cliente corrige. */
export function stepForField(field: string | null | undefined): CheckoutStep {
  if (!field) return 4;
  if (["name", "email", "phone", "document", "contact"].includes(field)) return 1;
  if (["zip", "street", "number", "complement", "district", "city", "state", "recipient", "address", "shipping", "pickup_terms"].includes(field)) return 2;
  if (field === "payment" || field === "paymentMethod") return 3;
  return 4;
}

// ---------------------------------------------------------------- máscaras (só visuais; o servidor limpa e valida)
export function formatPhone(v: string): string {
  const d = digits(v).slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : "";
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}
export function formatDocument(v: string): string {
  const d = digits(v).slice(0, 14);
  if (d.length <= 11) return d.replace(/^(\d{3})(\d)/, "$1.$2").replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d{1,2})$/, ".$1-$2");
  return d.replace(/^(\d{2})(\d)/, "$1.$2").replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d)/, ".$1/$2").replace(/(\d{4})(\d{1,2})$/, "$1-$2");
}

// ---------------------------------------------------------------- requisição
const str = (max: number) => z.string().max(max);
export const checkoutRequestSchema = z.object({
  contact: z.object({ name: str(120), email: str(160), phone: str(20), document: str(20) }).strict(),
  address: z.object({ zip: str(9), street: str(150), number: str(20), complement: str(60), district: str(80), city: str(80), state: str(2), recipient: str(120) }).strict(),
  shippingOptionId: z.string().max(120).nullable(),
  pickupTermsAccepted: z.boolean().optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).nullable(),
  notes: str(500),
  idempotencyKey: z.string().uuid(),
  expected: z.object({
    totalCents: z.number().int().min(0),
    shippingCents: z.number().int().min(0),
    lines: z.array(z.object({ offerId: z.string().uuid(), quantity: z.number().int().positive(), unitPriceCents: z.number().int().min(0) }).strict()).max(checkoutConfig.maxItemsPerCart),
    partnerDiscount: z.boolean().optional(),
    couponCode: z.string().max(40).nullable().optional(),
  }).strict(),
}).strict();
export type CheckoutRequest = z.infer<typeof checkoutRequestSchema>;

/** Requisição → entrada do serviço (`placeOrder` revalida tudo com as regras dele). */
export function toCheckoutInput(r: CheckoutRequest) {
  const opt = (v: string) => (v.trim() ? v : null);
  return {
    name: r.contact.name, email: r.contact.email, phone: r.contact.phone, document: opt(r.contact.document),
    address: { zip: r.address.zip, street: r.address.street, number: r.address.number, complement: opt(r.address.complement), district: r.address.district,
      city: r.address.city, state: r.address.state, recipient: opt(r.address.recipient) },
    notes: opt(r.notes), shippingOptionId: r.shippingOptionId, pickupTermsAccepted: r.pickupTermsAccepted, idempotencyKey: r.idempotencyKey, expected: r.expected,
  };
}

/** Linhas cujo preço unitário mudou entre duas respostas do SERVIDOR (só para destacar na tela). */
export function changedPriceOfferIds(before: { offerId: string; unitPriceCents: number | null }[], after: { offerId: string; unitPriceCents: number | null }[]): string[] {
  return after.filter((a) => { const b = before.find((x) => x.offerId === a.offerId); return b != null && b.unitPriceCents !== a.unitPriceCents; }).map((a) => a.offerId);
}

/**
 * Pedido de orçamento guiado — lógica do fluxo (sem JSX, testável). A interface guarda o estado; o SERVIDOR valida tudo
 * de novo (`quoteRequestSchema`). Limites vêm de `config/quotes.ts`, os mesmos do schema.
 */
import { MATERIAL_CONDITIONS, quoteItemLimits, quoteRequestLimits as L } from "@config/quotes";

/**
 * Item do pedido. `offerId` = produto do catálogo (descrição vem do servidor); sem ele, descrição livre do produto/peça.
 * Para conserto (opcional): `problem` = o que está acontecendo; `conditions` = códigos de `MATERIAL_CONDITIONS`.
 */
export type QuoteItemDraft = { key: string; offerId: string | null; offerLabel: string | null; description: string; quantity: string; problem: string; conditions: string[] };
export type QuoteContact = { name: string; email: string; phone: string; company: string; zip: string };
export type QuoteDraft = { items: QuoteItemDraft[]; message: string; contact: QuoteContact };

export const QUOTE_STEPS = [{ n: 1, label: "Itens" }, { n: 2, label: "Contato" }, { n: 3, label: "Revisão" }] as const;
export const emptyContact: QuoteContact = { name: "", email: "", phone: "", company: "", zip: "" };

/** Quantidade digitada → inteiro válido, ou null. Só dígitos: "1.000" e "1 000" contam como 1000. */
export function parseQuantity(raw: string): number | null {
  const digits = raw.replace(/[\s.]/g, "");
  if (!/^\d{1,7}$/.test(digits)) return null;
  const n = Number(digits);
  return n >= 1 && n <= L.maxQuantity ? n : null;
}
/** Campo de quantidade: aceita só dígitos e não passa do limite. */
export const cleanQuantity = (raw: string) => raw.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, String(L.maxQuantity).length);
/** Botões − e +: nunca abaixo de 1 nem acima do limite; valor inválido volta para 1. */
export function stepQuantity(raw: string, delta: 1 | -1): string {
  const n = parseQuantity(raw) ?? 1;
  return String(Math.min(L.maxQuantity, Math.max(1, n + delta)));
}

export function newItem(key: string): QuoteItemDraft { return { key, offerId: null, offerLabel: null, description: "", quantity: "1", problem: "", conditions: [] }; }
export const conditionLabel = (code: string) => MATERIAL_CONDITIONS.find((c) => c.code === code)?.label ?? null;
/** Marca/desmarca uma condição conhecida. "Não sei avaliar" e "Sem dano aparente" não convivem com danos marcados. */
export function toggleCondition(selected: string[], code: string): string[] {
  if (!conditionLabel(code)) return selected;
  if (selected.includes(code)) return selected.filter((c) => c !== code);
  const exclusive = ["unknown", "no_visible_damage"];
  return exclusive.includes(code) ? [code] : [...selected.filter((c) => !exclusive.includes(c)), code];
}

/** Item com relato de conserto (o que está acontecendo e/ou condições). Só itens livres: o do catálogo é só quantidade. */
export const hasRepair = (i: QuoteItemDraft) => !i.offerId && (i.problem.trim() !== "" || i.conditions.some((c) => conditionLabel(c)));
export const REPAIR_HEADER = "Itens para conserto — relato do cliente (não é diagnóstico):";

/**
 * Observações enviadas: o texto livre do cliente, intacto, e depois o relato de conserto de cada item (o item do
 * orçamento só guarda descrição e quantidade — sem migration nesta etapa). Cada relato é identificado pela posição
 * na revisão, pela quantidade e pela descrição EXATA do item, que é como o item aparece no painel (a posição sozinha
 * não basta: o painel não garante a mesma ordem). Descrições repetidas com relato são barradas em `itemErrors`.
 * Nada é cortado aqui: acima do limite do servidor, `messageOverflow` impede o envio.
 */
export function composeMessage(d: Pick<QuoteDraft, "items" | "message">): string {
  const blocks: string[] = [];
  d.items.forEach((i, n) => {
    if (!hasRepair(i)) return;
    const problem = i.problem.trim(); const conds = i.conditions.map(conditionLabel).filter(Boolean);
    blocks.push([`• Item ${n + 1} — ${parseQuantity(i.quantity) ?? i.quantity}× ${i.description.trim()}`,
      problem && `O que está acontecendo: ${problem}`, conds.length && `Condições informadas: ${conds.join(", ")}`].filter(Boolean).join("\n"));
  });
  const free = d.message.trim();
  return [free, blocks.length ? `${REPAIR_HEADER}\n${blocks.join("\n")}` : ""].filter(Boolean).join("\n\n");
}
/** Quanto o texto composto passa do limite do servidor (0 = cabe). */
export const messageOverflow = (d: Pick<QuoteDraft, "items" | "message">) => Math.max(0, composeMessage(d).length - L.maxMessageChars);
export const messageTooLong = (d: Pick<QuoteDraft, "items" | "message">) => messageOverflow(d) > 0;
export const messageOverflowError = (over: number) =>
  `As observações e os relatos de conserto somam mais que os ${L.maxMessageChars.toLocaleString("pt-BR")} caracteres aceitos. Resuma pelo menos ${over.toLocaleString("pt-BR")} caractere${over === 1 ? "" : "s"} — nada foi apagado.`;
export const MAX_PROBLEM_CHARS = quoteItemLimits.maxProblemChars;
export const canAddItem = (items: QuoteItemDraft[]) => items.length < L.maxItems;

export type ItemErrors = Record<string, { description?: string; quantity?: string }>;
export function itemErrors(items: QuoteItemDraft[]): ItemErrors {
  const out: ItemErrors = {};
  for (const i of items) {
    const e: { description?: string; quantity?: string } = {};
    if (!i.offerId && i.description.trim().length < L.minDescriptionChars) e.description = "Informe o produto ou a peça: o que é e, se souber, modelo ou medida.";
    if (parseQuantity(i.quantity) == null) e.quantity = `Informe uma quantidade entre 1 e ${L.maxQuantity.toLocaleString("pt-BR")}.`;
    if (e.description || e.quantity) out[i.key] = e;
  }
  // mesma descrição em dois itens com relato de conserto: o painel não teria como saber qual relato é de qual item
  const norm = (t: string) => t.trim().toLowerCase().replace(/\s+/g, " ");
  const free = items.filter((i) => !i.offerId && norm(i.description).length >= L.minDescriptionChars);
  for (const i of free) {
    const twins = free.filter((j) => norm(j.description) === norm(i.description));
    if (twins.length > 1 && twins.some(hasRepair) && !out[i.key]?.description)
      out[i.key] = { ...out[i.key], description: "Outro item tem esta mesma descrição. Diferencie-os (ex.: “módulo 1”, “módulo 2”) ou junte as quantidades em um item." };
  }
  return out;
}

/** Ajuda local com as MESMAS regras do schema do service (que valida de novo). */
export function contactErrors(c: QuoteContact): Partial<Record<keyof QuoteContact, string>> {
  const e: Partial<Record<keyof QuoteContact, string>> = {};
  if (c.name.trim().length < 3) e.name = "Informe seu nome.";
  const phone = c.phone.trim(); const digits = phone.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 13 || phone.length > 20) e.phone = "Informe um telefone/WhatsApp com DDD.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email.trim())) e.email = "Informe um e-mail válido.";
  const zip = c.zip.replace(/\D/g, "");
  if (zip && zip.length !== 8) e.zip = "O CEP tem 8 dígitos.";
  return e;
}

/** Corpo para a action: só o que o schema aceita. Nenhum preço sai do navegador. */
export function buildQuotePayload(d: QuoteDraft) {
  return {
    items: d.items.map((i) => (i.offerId ? { offerId: i.offerId, quantity: parseQuantity(i.quantity) } : { description: i.description.trim(), quantity: parseQuantity(i.quantity) })),
    message: composeMessage(d) || null,
    name: d.contact.name.trim(), email: d.contact.email.trim(), phone: d.contact.phone.trim(),
    company: d.contact.company.trim() || null, zip: d.contact.zip.replace(/\D/g, "") || undefined,
  };
}

/** Para onde levar o cliente quando o servidor aponta um campo; sem campo conhecido, fica onde está (revisão). */
export function stepForQuoteField(field: string | null | undefined): 1 | 2 | null {
  if (field === "items" || field === "quantity" || field === "description" || field === "message") return 1;
  if (field === "name" || field === "email" || field === "phone" || field === "company" || field === "zip" || field === "document") return 2;
  return null;
}

/** Texto do item na revisão. */
export const itemLabel = (i: QuoteItemDraft) => (i.offerId ? i.offerLabel ?? "Produto do catálogo" : i.description.trim());
export const formatQuantity = (raw: string) => (parseQuantity(raw) ?? 0).toLocaleString("pt-BR");

/** Mensagem padrão do WhatsApp: genérica — nada de nome, e-mail, telefone ou número do pedido sem o cliente escolher. */
export const QUOTE_WHATSAPP_TEXT = "Olá! Gostaria de falar sobre um orçamento.";
export const quoteWhatsappHref = (url: string) => `${url}?text=${encodeURIComponent(QUOTE_WHATSAPP_TEXT)}`;

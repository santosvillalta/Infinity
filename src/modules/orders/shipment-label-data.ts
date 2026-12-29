import { formatBRL } from "@/lib/money";

/**
 * R-237 P1 (docs/03-funcionalidades/COPIAR_DADOS_ENVIO.md) — regras PURAS do quadro "Dados para a etiqueta do Melhor Envio": monta os campos
 * (cada um copiável), o texto de "Copiar tudo" e os avisos do que falta. Sem banco, sem rede, sem efeito colateral: o que entra é o que a
 * página do pedido JÁ leu; nada é gravado nem enviado (a cópia é feita no navegador). Nunca inventa dado que falta.
 */
export type LabelVolume = { weightGrams: number; heightMm: number; widthMm: number; lengthMm: number };
export type LabelInput = {
  customer: { name?: string | null; email?: string | null; phone?: string | null; document?: string | null };
  address: Record<string, string | null | undefined>;
  items: { productId: string; name: string; offerLabel: string | null; quantity: number; totalCents: number; volume: LabelVolume | null }[];
  service: string | null; shippingCents: number;
};
export type LabelField = { id: string; label: string; value: string; empty: boolean; note?: string };
export type LabelGroup = { id: string; title: string; fields: LabelField[] };
export type LabelWarning = { id: "no-document" | "bad-phone" | "no-weight"; text: string; productId?: string };
export type LabelData = { groups: LabelGroup[]; warnings: LabelWarning[]; text: string; totalWeightGrams: number | null };

export const NOT_INFORMED = "(não informado)";
export const onlyDigits = (v: unknown) => String(v ?? "").replace(/\D/g, "");

/** Sem quebra de linha nem caractere de controle (nem inversão de texto) dentro de um campo: colar num campo do site não vira várias linhas. */
export function cleanField(v: unknown): string {
  return String(v ?? "")
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202E\u2066-\u2069\uFEFF]/g, " ")
    .replace(/\s+/g, " ").trim();
}

const cm = (mm: number) => String(Math.round((mm / 10) * 10) / 10).replace(".", ",");
const mk = (id: string, label: string, raw: string, extra?: Partial<LabelField>): LabelField => ({ id, label, value: raw, empty: raw === "", ...extra });

export function buildLabelData(i: LabelInput): LabelData {
  const warnings: LabelWarning[] = [];
  const doc = onlyDigits(i.customer.document);
  const docOk = doc.length === 11 || doc.length === 14;
  if (!docOk) warnings.push({ id: "no-document", text: "Falta o CPF ou CNPJ do cliente (o documento é opcional na compra). Peça ao cliente e preencha direto no Melhor Envio. Se ele não informar, não compre a etiqueta ainda." });
  const phone = onlyDigits(i.customer.phone);
  if (phone.length < 10) warnings.push({ id: "bad-phone", text: "O telefone do cliente está vazio ou incompleto (precisa de DDD e número). Confira com o cliente antes de comprar a etiqueta." });
  for (const it of i.items) if (!it.volume) warnings.push({ id: "no-weight", productId: it.productId, text: `Faltam peso e medidas de “${cleanField(it.name)}”. Cadastre em Produtos → Frete e medidas antes de comprar a etiqueta.` });

  const a = i.address;
  const recipient: LabelField[] = [
    mk("name", "Nome", cleanField(i.customer.name || a.recipient)),
    mk("document", "CPF/CNPJ", docOk ? doc : ""),
    mk("phone", "Telefone", phone),
    mk("email", "E-mail", cleanField(i.customer.email)),
  ];
  const address: LabelField[] = [
    mk("zip", "CEP", onlyDigits(a.zip)), mk("street", "Rua", cleanField(a.street)), mk("number", "Número", cleanField(a.number)),
    mk("complement", "Complemento", cleanField(a.complement)), mk("district", "Bairro", cleanField(a.district)),
    mk("city", "Cidade", cleanField(a.city)), mk("state", "UF", cleanField(a.state)),
  ];
  const items: LabelField[] = i.items.map((it, n) => mk(`item${n + 1}`, `Item ${n + 1}`, `${it.quantity}× ${cleanField(it.name)}${it.offerLabel ? ` (${cleanField(it.offerLabel)})` : ""} — ${cleanField(formatBRL(it.totalCents))}`));
  const pack: LabelField[] = [];
  let total: number | null = 0;
  i.items.forEach((it, n) => {
    const k = n + 1; const v = it.volume;
    pack.push(mk(`vol${k}-weight`, `Volume ${k} — peso (g)`, v ? String(v.weightGrams) : "", { note: cleanField(it.name) }));
    pack.push(mk(`vol${k}-height`, `Volume ${k} — altura (cm)`, v ? cm(v.heightMm) : ""));
    pack.push(mk(`vol${k}-width`, `Volume ${k} — largura (cm)`, v ? cm(v.widthMm) : ""));
    pack.push(mk(`vol${k}-length`, `Volume ${k} — comprimento (cm)`, v ? cm(v.lengthMm) : ""));
    total = v && total !== null ? total + v.weightGrams * it.quantity : null;
  });
  pack.push(mk("total-weight", "Peso total do pedido (g)", total === null ? "" : String(total)));
  const ship: LabelField[] = [mk("service", "Serviço escolhido", cleanField(i.service)), mk("shipping", "Frete cobrado", cleanField(formatBRL(i.shippingCents)))];

  const groups: LabelGroup[] = [
    { id: "recipient", title: "Destinatário", fields: recipient }, { id: "address", title: "Endereço", fields: address },
    { id: "items", title: "Itens e valores", fields: items }, { id: "package", title: "Pacote — cadastro de hoje", fields: pack }, { id: "shipping", title: "Envio", fields: ship },
  ];
  const text = groups.map((g) => [g.title.toUpperCase(), ...g.fields.map((f) => `${cleanField(f.label)}: ${f.empty ? NOT_INFORMED : f.value}`)].join("\n")).join("\n\n");
  return { groups, warnings, text, totalWeightGrams: total };
}

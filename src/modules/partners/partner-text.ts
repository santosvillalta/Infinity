/**
 * Textos do parceiro editáveis no painel (Arq 51, PR 2 — docs/03-funcionalidades/LINK_PARCEIRO.md §14). Puro (sem banco, sem React): o
 * servidor valida e o navegador mostra a prévia com as MESMAS funções.
 *
 * Segurança: o texto nunca vira HTML. Ele é quebrado em pedaços `{ text, bold }` e cada pedaço vai para a tela como TEXTO (o React e o e-mail
 * escapam). O único "formato" é o negrito entre asteriscos (`*assim*`), aplicado ao MODELO antes de trocar as variáveis — o valor de uma
 * variável (ex.: um nome com `*`) nunca liga nem desliga negrito. `<`, `>`, chaves soltas, variável desconhecida e caractere de controle são
 * recusados ao salvar.
 *
 * Os avisos que explicam a regra do desconto (cupom que vale no lugar, frete grátis, "o checkout decide") NÃO são editáveis: precisam dizer a
 * verdade em cada combinação (§13). Editável é só o texto de boas-vindas/benefício de cada posição.
 */
import { ValidationError } from "@/lib/errors";
import { hasControlChars } from "@/lib/text";
import type { PartnerPosition } from "./partner-display";

export const TEXT_VARS = ["parceiro", "desconto", "validade", "economia", "preco"] as const;
export type TextVar = (typeof TEXT_VARS)[number];
export type TextValues = Partial<Record<TextVar, string>>;

export const VAR_HINTS: Record<TextVar, string> = {
  parceiro: "nome do parceiro (ex.: RGBTech)",
  desconto: "o percentual (ex.: 10%)",
  validade: "até quando vale (ex.: 27/12)",
  economia: "quanto o cliente economiza (ex.: R$ 25,00)",
  preco: "o preço do produto com o desconto (ex.: R$ 225,00)",
};

type Spec = { vars: readonly TextVar[]; max: number; bold: boolean; def: string };
/**
 * Por posição: variáveis aceitas, limite de caracteres, se o negrito vale e o texto padrão (o aprovado no PR 1 — sem texto salvo, a loja fica
 * igual). E-mail e página do pedido só aceitam `{parceiro}`: o pedido é antigo, e o % e a validade de hoje não são os dele (o nome é o
 * congelado no pedido). Sem negrito ali: é o rótulo de uma linha de valores.
 */
export const TEXT_SPECS: Record<PartnerPosition, Spec> = {
  topo: { vars: ["parceiro", "desconto", "validade"], max: 200, bold: true,
    def: "*Bem-vindo, cliente {parceiro}!* Você tem *{desconto} de desconto* em todos os produtos: os preços já aparecem com o desconto. Válido até {validade}." },
  cartoes: { vars: ["parceiro", "desconto"], max: 60, bold: true, def: "com a parceria {parceiro}" },
  produto: { vars: ["parceiro", "desconto", "preco", "economia"], max: 90, bold: true, def: "Preço com a parceria {parceiro} ({desconto})" },
  carrinho: { vars: ["parceiro", "desconto", "validade", "economia"], max: 160, bold: true,
    def: "Desconto {parceiro} aplicado automaticamente: você não precisa digitar nenhum cupom." },
  checkout: { vars: ["parceiro", "desconto", "validade", "economia"], max: 160, bold: true,
    def: "Desconto {parceiro} aplicado automaticamente: você não precisa digitar nenhum cupom." },
  email: { vars: ["parceiro"], max: 60, bold: false, def: "Desconto parceiro {parceiro}" },
  pedido: { vars: ["parceiro"], max: 60, bold: false, def: "Desconto parceiro {parceiro}" },
};

/** O texto padrão da faixa quando o painel desligou os preços com desconto (cartões ou produto): a faixa não pode dizer que eles já aparecem. */
export const TOPO_WITHOUT_PRICES = "*Bem-vindo, cliente {parceiro}!* Você tem *{desconto} de desconto* em todos os produtos, aplicado automaticamente no carrinho. Válido até {validade}.";

export type TextPart = { text: string; bold: boolean };

const TOKEN = /\{([a-z]+)\}/g;

/** Modelo + valores → pedaços de texto (negrito pelo MODELO; valores entram como texto puro). Variável sem valor fica vazia. */
export function templateParts(template: string, values: TextValues): TextPart[] {
  const out: TextPart[] = [];
  template.split("*").forEach((seg, i) => {
    const text = seg.replace(TOKEN, (_, v: string) => ((TEXT_VARS as readonly string[]).includes(v) ? values[v as TextVar] ?? "" : ""));
    if (text) out.push({ text, bold: i % 2 === 1 });
  });
  return out;
}

/** O mesmo, em texto corrido (rótulo do e-mail, `aria-label`, texto alternativo). */
export const templateText = (template: string, values: TextValues) => templateParts(template, values).map((p) => p.text).join("");

/**
 * Texto do formulário → o que vai para o banco: `null` = usar o padrão (vazio ou igual ao padrão). Espaços repetidos e quebras de linha viram
 * um espaço. Recusa (com a posição no campo, para a tela marcar o certo) o que não pode ir para a loja.
 */
export function parseTemplate(pos: PartnerPosition, raw: unknown): string | null {
  const spec = TEXT_SPECS[pos];
  const field = `text_${pos}`;
  const s = (raw == null ? "" : String(raw)).replace(/\s+/g, " ").trim();
  if (!s || s === spec.def) return null;
  if (s.length > spec.max) throw new ValidationError(`Este texto pode ter até ${spec.max} caracteres (tem ${s.length}).`, field);
  if (hasControlChars(s)) throw new ValidationError("O texto tem um caractere invisível. Apague e digite de novo.", field);
  if (/[<>]/.test(s)) throw new ValidationError("O texto não pode ter < nem >. Ele aparece como texto simples (sem código).", field);
  const rest = s.replace(TOKEN, (m, v: string) => ((spec.vars as readonly string[]).includes(v) ? "" : m));
  const bad = /\{[^{}]*\}?|\}/.exec(rest);
  if (bad) {
    const name = /^\{([a-z]+)\}$/.exec(bad[0])?.[1];
    throw new ValidationError(name && (TEXT_VARS as readonly string[]).includes(name)
      ? `A variável {${name}} não vale nesta posição. Aqui valem: ${spec.vars.map((v) => `{${v}}`).join(" ")}.`
      : `"${bad[0]}" não é uma variável. Use só: ${spec.vars.map((v) => `{${v}}`).join(" ")} (com as chaves e sem acento).`, field);
  }
  if (s.includes("*") && !spec.bold) throw new ValidationError("Aqui não vale negrito: tire os asteriscos (*).", field);
  if ((s.split("*").length - 1) % 2 === 1) throw new ValidationError("Falta fechar o negrito: os asteriscos (*) vão em pares, *assim*.", field);
  return s;
}

/** Percentual escrito à mão ("10%") em vez de `{desconto}`: o painel avisa, sem bloquear, porque o texto não acompanha a mudança do desconto (r251 N-1). */
export const hasTypedPercent = (t: string) => /\d\s*%/.test(t);

/** O texto que vale na posição: o salvo, ou o padrão. */
export const effectiveTemplate = (pos: PartnerPosition, saved: string | null | undefined) => saved || TEXT_SPECS[pos].def;

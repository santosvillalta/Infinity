/**
 * MINIMIZAÇÃO DA PERGUNTA — Infinity AI R1. A pergunta digitada pelo administrador vai ao provedor externo; dado
 * pessoal não deveria. Política: se a pergunta CONTÉM um identificador pessoal reconhecível, NADA é enviado e a tela
 * pede para reformular (não redigimos em silêncio — o administrador precisa saber o que saiu do sistema).
 * Limite honesto: regex não reconhece todo dado pessoal (ex.: um nome próprio). É a primeira barreira; as outras são
 * arquiteturais — o contexto montado pelo servidor não contém dado de cliente, e as ferramentas não buscam por pessoa.
 */
export type PrivacyFinding = "email" | "cpf" | "cnpj" | "phone" | "card" | "cep";

const CHECKS: [PrivacyFinding, RegExp][] = [
  ["email", /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i],
  ["cpf", /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/],
  ["cnpj", /\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/],
  // cartão: 13–19 dígitos com espaços/hífens opcionais
  ["card", /\b(?:\d[ -]?){12,18}\d\b/],
  // telefone BR: (11) 91234-5678 · 11912345678 · +55 11 ...
  ["phone", /(?:\+?55[\s-]?)?\(?\b\d{2}\)?[\s-]?9?\d{4}[\s-]?\d{4}\b/],
  ["cep", /\b\d{5}-\d{3}\b/],
];

export const PRIVACY_LABEL: Record<PrivacyFinding, string> = { email: "e-mail", cpf: "CPF", cnpj: "CNPJ", phone: "telefone", card: "número de cartão", cep: "CEP" };

/** Achados de dado pessoal na pergunta (vazio = pode seguir). */
export function screenQuestion(q: string): PrivacyFinding[] {
  const found = new Set<PrivacyFinding>();
  for (const [k, re] of CHECKS) if (re.test(q)) found.add(k);
  // um CNPJ casa também com o padrão de cartão/telefone; um CPF casa com telefone — mostramos o mais específico
  if (found.has("cnpj")) { found.delete("card"); found.delete("phone"); found.delete("cpf"); }
  if (found.has("cpf")) { found.delete("phone"); found.delete("card"); }
  if (found.has("card")) found.delete("phone");
  return [...found];
}

/** Normaliza a pergunta: sem controles/invisíveis/bidi, espaços colapsados, sem marcação. */
export function normalizeQuestion(raw: string): string {
  return raw.replace(/[\u0000-\u0008\u000b-\u001f\u007f​-‏‪-‮⁠-⁤⁦-⁩﻿]/g, "")
    .replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

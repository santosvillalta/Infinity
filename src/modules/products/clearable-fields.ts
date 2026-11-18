/**
 * Campos do cadastro que PROMETEM "vazio = padrão" na tela (Garantia: "Vazio = texto padrão da loja"; Prazo de despacho: "Vazio = padrão da loja").
 * O formulário do painel manda texto vazio como `undefined` (`formToObject`), e o schema parcial do produto trata `undefined` como "campo
 * ausente": o valor antigo ficava e o padrão nunca voltava. Aqui, e só aqui, um campo PRESENTE no envio e vazio vira `null` (= padrão da loja).
 * Os demais textos opcionais (descrição, SEO, troca…) seguem como sempre: esvaziar um deles não apaga nada. Slug fica de fora de propósito
 * ("vazio = gerado do nome": não pode virar nulo).
 */
export const CLEAR_WHEN_EMPTY = ["warrantyText", "leadTimeDays"] as const;

/** `get` = `fd.get`: devolve o texto enviado ou `null` quando o campo nem veio no envio (outra aba) — esse NÃO é tocado. */
export function applyEmptyClears<T extends Record<string, unknown>>(raw: T, get: (key: string) => unknown): T {
  const out: Record<string, unknown> = { ...raw };
  for (const k of CLEAR_WHEN_EMPTY) {
    const v = get(k);
    if (typeof v === "string" && v.trim() === "") out[k] = null;
  }
  return out as T;
}
